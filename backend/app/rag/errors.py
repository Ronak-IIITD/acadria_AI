"""Stable internal failure categories; never carry upstream secrets or source text."""


class IndexConflict(ValueError):
    """Permanent immutable-version or index-lineage collision."""


class StorageUnavailable(RuntimeError):
    """Retryable database/codec availability failure, with no local-data fallback."""


class RuntimeUnavailable(RuntimeError):
    """V2 is enabled but its explicit configuration is incomplete or invalid."""
