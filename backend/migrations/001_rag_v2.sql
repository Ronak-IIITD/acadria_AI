CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE rag_v2_notebooks (
    owner_id text NOT NULL,
    notebook_id text NOT NULL,
    title text NOT NULL,
    is_default boolean NOT NULL DEFAULT false,
    PRIMARY KEY (owner_id, notebook_id)
);
CREATE UNIQUE INDEX rag_v2_one_default_notebook ON rag_v2_notebooks(owner_id) WHERE is_default;

CREATE TABLE rag_v2_sources (
    owner_id text NOT NULL,
    notebook_id text NOT NULL,
    document_id text NOT NULL,
    desired_version text NOT NULL,
    active_version text,
    state text NOT NULL CHECK (state IN (
        'uploaded','extracting','chunking','indexing','ready','partial','failed','deleted')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    deleted_at timestamptz,
    PRIMARY KEY (owner_id, document_id),
    UNIQUE (owner_id, notebook_id, document_id),
    FOREIGN KEY (owner_id, notebook_id) REFERENCES rag_v2_notebooks
);

CREATE TABLE rag_v2_versions (
    owner_id text NOT NULL,
    notebook_id text NOT NULL,
    document_id text NOT NULL,
    source_version text NOT NULL,
    metadata jsonb NOT NULL,
    storage_ref text NOT NULL CHECK (length(storage_ref)>0),
    model_id text NOT NULL,
    revision text NOT NULL,
    dimension integer NOT NULL CHECK (dimension=768),
    state text NOT NULL DEFAULT 'uploaded' CHECK (state IN (
        'uploaded','extracting','chunking','indexing','ready','partial','failed','deleted')),
    coverage jsonb,
    index_sha256 text,
    PRIMARY KEY (owner_id, notebook_id, document_id, source_version),
    UNIQUE (owner_id, notebook_id, document_id, source_version, model_id, revision, dimension),
    FOREIGN KEY (owner_id, notebook_id, document_id) REFERENCES rag_v2_sources(owner_id, notebook_id, document_id),
    CHECK ((metadata->'source'->>'document_id'=document_id
       AND metadata->'source'->>'source_version'=source_version
       AND metadata->>'embedding_model'=model_id
       AND coalesce(metadata->>'embedding_revision','')=revision
       AND (metadata->>'embedding_dimension')::integer=dimension) IS TRUE)
);
ALTER TABLE rag_v2_sources ADD FOREIGN KEY (owner_id, notebook_id, document_id, desired_version)
    REFERENCES rag_v2_versions(owner_id, notebook_id, document_id, source_version) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE rag_v2_sources ADD FOREIGN KEY (owner_id, notebook_id, document_id, active_version)
    REFERENCES rag_v2_versions(owner_id, notebook_id, document_id, source_version) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE rag_v2_jobs (
    job_id text PRIMARY KEY,
    owner_id text NOT NULL,
    notebook_id text NOT NULL,
    document_id text NOT NULL,
    source_version text NOT NULL,
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','retry','complete','failed','cancelled')),
    attempt integer NOT NULL DEFAULT 0 CHECK (attempt>=0),
    worker_id text,
    token text,
    lease_until timestamptz,
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    error_code text CHECK (error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
    UNIQUE (owner_id, notebook_id, document_id, source_version),
    FOREIGN KEY (owner_id, notebook_id, document_id, source_version) REFERENCES rag_v2_versions
);
CREATE INDEX rag_v2_job_queue ON rag_v2_jobs(state, available_at);

CREATE TABLE rag_v2_blocks (
    owner_id text NOT NULL,
    notebook_id text NOT NULL,
    document_id text NOT NULL,
    source_version text NOT NULL,
    block_id text NOT NULL,
    data jsonb NOT NULL,
    raw_length integer GENERATED ALWAYS AS (char_length(data->>'raw_text')) STORED,
    PRIMARY KEY (owner_id, notebook_id, document_id, source_version, block_id),
    UNIQUE (owner_id, notebook_id, document_id, source_version, block_id, raw_length),
    FOREIGN KEY (owner_id, notebook_id, document_id, source_version) REFERENCES rag_v2_versions,
    CHECK ((data->>'owner_id'=owner_id AND data->>'block_id'=block_id
        AND data->'source'->>'document_id'=document_id
        AND data->'source'->>'source_version'=source_version
        AND char_length(data->>'raw_text')>0) IS TRUE)
);

CREATE TABLE rag_v2_chunks (
    owner_id text NOT NULL,
    notebook_id text NOT NULL,
    document_id text NOT NULL,
    source_version text NOT NULL,
    chunk_id text NOT NULL,
    parent_id text,
    kind text NOT NULL CHECK (kind IN ('parent','child')),
    parent_kind text GENERATED ALWAYS AS (CASE WHEN kind='child' THEN 'parent' END) STORED,
    retrieval_text text NOT NULL CHECK (length(retrieval_text)>0),
    token_count integer NOT NULL CHECK (token_count>0),
    search_vector tsvector GENERATED ALWAYS AS (to_tsvector('english', retrieval_text)) STORED,
    PRIMARY KEY (owner_id, notebook_id, document_id, source_version, chunk_id),
    UNIQUE (owner_id, notebook_id, document_id, source_version, chunk_id, kind),
    FOREIGN KEY (owner_id, notebook_id, document_id, source_version) REFERENCES rag_v2_versions,
    FOREIGN KEY (owner_id, notebook_id, document_id, source_version, parent_id, parent_kind)
        REFERENCES rag_v2_chunks(owner_id, notebook_id, document_id, source_version, chunk_id, kind)
        DEFERRABLE INITIALLY DEFERRED,
    CHECK ((kind='parent' AND parent_id IS NULL) OR (kind='child' AND parent_id IS NOT NULL))
);
CREATE INDEX rag_v2_chunks_fts ON rag_v2_chunks USING gin(search_vector);

CREATE TABLE rag_v2_spans (
    owner_id text NOT NULL,
    notebook_id text NOT NULL,
    document_id text NOT NULL,
    source_version text NOT NULL,
    chunk_id text NOT NULL,
    position integer NOT NULL CHECK (position>=0),
    block_id text NOT NULL,
    raw_length integer NOT NULL,
    char_start integer NOT NULL CHECK (char_start>=0),
    char_end integer NOT NULL CHECK (char_end>char_start AND char_end<=raw_length),
    PRIMARY KEY (owner_id, notebook_id, document_id, source_version, chunk_id, position),
    FOREIGN KEY (owner_id, notebook_id, document_id, source_version, chunk_id) REFERENCES rag_v2_chunks ON DELETE CASCADE,
    FOREIGN KEY (owner_id, notebook_id, document_id, source_version, block_id, raw_length)
        REFERENCES rag_v2_blocks(owner_id, notebook_id, document_id, source_version, block_id, raw_length)
);

CREATE TABLE rag_v2_embeddings (
    owner_id text NOT NULL,
    notebook_id text NOT NULL,
    document_id text NOT NULL,
    source_version text NOT NULL,
    chunk_id text NOT NULL,
    kind text NOT NULL DEFAULT 'child' CHECK (kind='child'),
    model_id text NOT NULL,
    revision text NOT NULL,
    dimension integer NOT NULL CHECK (dimension=768),
    embedding vector(768),
    error_code text CHECK (error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
    PRIMARY KEY (owner_id, notebook_id, document_id, source_version, chunk_id),
    FOREIGN KEY (owner_id, notebook_id, document_id, source_version, chunk_id, kind)
        REFERENCES rag_v2_chunks(owner_id, notebook_id, document_id, source_version, chunk_id, kind) ON DELETE CASCADE,
    FOREIGN KEY (owner_id, notebook_id, document_id, source_version, model_id, revision, dimension)
        REFERENCES rag_v2_versions(owner_id, notebook_id, document_id, source_version, model_id, revision, dimension),
    CHECK ((embedding IS NULL AND error_code IS NOT NULL)
        OR (embedding IS NOT NULL AND error_code IS NULL AND (embedding <#> embedding)<0))
);

CREATE TABLE rag_v2_cleanup (
    owner_id text NOT NULL,
    notebook_id text NOT NULL,
    document_id text NOT NULL,
    source_version text NOT NULL,
    storage_ref text NOT NULL,
    PRIMARY KEY (owner_id, notebook_id, document_id, source_version),
    FOREIGN KEY (owner_id, notebook_id, document_id, source_version) REFERENCES rag_v2_versions
);
