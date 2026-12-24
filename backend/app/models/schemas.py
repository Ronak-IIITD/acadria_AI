from app.services.openrouter_service import DEFAULT_MODEL
from pydantic import BaseModel, Field, StringConstraints, field_validator
from typing import Annotated, List, Optional, Literal
from enum import Enum
from app.config import MAX_QUERY_LENGTH, MIN_QUERY_LENGTH


class FileType(str, Enum):
    PDF = "PDF"
    TXT = "TXT"
    DOCX = "DOCX"
    MD = "MD"
    RTF = "RTF"


class DocumentStatus(str, Enum):
    """Document processing status."""
    UPLOADING = "uploading"
    PROCESSING = "processing"
    READY = "ready"
    PARTIAL = "partial"
    FAILED = "failed"
    DELETED = "deleted"


class DocumentUpload(BaseModel):
    filename: str
    content: str  # Base64 encoded
    file_type: FileType


class DocumentResponse(BaseModel):
    """Document metadata response."""
    id: str
    filename: str
    status: DocumentStatus
    chunks: int
    highlights: int
    size: int
    created_at: Optional[str] = None
    error: Optional[str] = None
    # Additive V2 fields; legacy clients ignore them and legacy responses omit them.
    state: Optional[str] = None
    source_version: Optional[str] = None
    coverage: Optional[dict] = None


class ChatMessage(BaseModel):
    text: str = Field(..., min_length=MIN_QUERY_LENGTH, max_length=MAX_QUERY_LENGTH)
    document_ids: Optional[List[str]] = Field(default=None, max_length=100)
    use_web_search: bool = False
    model: Optional[str] = DEFAULT_MODEL
    level_up_mode: bool = False  # Level Up+ mode for enhanced responses
    study_mode: Literal["default", "learning_guide", "socratic"] = "default"
    answer_length: Literal["concise", "standard", "detailed"] = "standard"
    custom_instructions: Optional[Annotated[str, StringConstraints(
        strict=True, strip_whitespace=True, max_length=400,
    )]] = None
    # Untrusted retrieval hints only; never evidence or source authorization.
    recent_questions: List[Annotated[str, StringConstraints(
        strict=True, strip_whitespace=True, min_length=1, max_length=2000,
    )]] = Field(default_factory=list, max_length=3)

    @field_validator('text')
    @classmethod
    def validate_text(cls, v: str) -> str:
        """Validate query text length and content"""
        if not v or not v.strip():
            raise ValueError('Query text cannot be empty or whitespace only')
        if len(v) > MAX_QUERY_LENGTH:
            raise ValueError(f'Query text exceeds maximum length of {MAX_QUERY_LENGTH} characters')
        if len(v) < MIN_QUERY_LENGTH:
            raise ValueError(f'Query text must be at least {MIN_QUERY_LENGTH} character(s)')
        return v.strip()

    @field_validator('custom_instructions')
    @classmethod
    def validate_custom_instructions(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        if any((ord(char) < 32 and char not in "\n\r\t") or 127 <= ord(char) <= 159 for char in v):
            raise ValueError('Custom instructions contain unsupported control characters')
        return v or None


class ContentBlock(BaseModel):
    """Structured content block from AI response"""
    type: Literal["text", "math", "code"]
    value: str
    language: Optional[str] = None  # For code blocks
    filename: Optional[str] = None  # Optional filename for code blocks


class CitedContentBlock(ContentBlock):
    citation_ids: List[str]


class ChatResponse(BaseModel):
    blocks: List[CitedContentBlock | ContentBlock]
    suggestions: List[dict] = []
    sources: List[dict] = []
    # Additive grounded-answer fields; legacy callers can ignore them.
    status: Optional[str] = None
    citations: List[dict] = []
    coverage: Optional[dict] = None
    limitations: List[str] = []


class ModelInfo(BaseModel):
    id: str
    name: str
    description: str
    is_local: bool = False
    context_length: Optional[int] = None
    input_modalities: List[str] = []
    curated: bool = True


class HealthResponse(BaseModel):
    status: str
    version: str
    models_loaded: int
