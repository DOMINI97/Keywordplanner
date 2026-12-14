from typing import List, Optional

from pydantic import BaseModel, Field, field_validator

COUNTRIES = {
    "US", "GB", "PK", "CA", "AU", "IN", "DE", "FR", "AE", "SA",
    "BR", "ES", "IT", "NL", "SE", "JP", "KR", "MX", "NG", "ZA",
}


def _clean_keyword(value: str) -> str:
    cleaned = " ".join(str(value or "").split()).strip().lower()
    if len(cleaned) < 2 or len(cleaned) > 100:
        raise ValueError("Keywords must be between 2 and 100 characters.")
    return cleaned


class InterestRequest(BaseModel):
    keywords: List[str] = Field(min_length=1, max_length=5)
    country: str = "US"
    timeframe: str = "today 12-m"
    language: str = "en-US"

    @field_validator("keywords")
    @classmethod
    def validate_keywords(cls, values: List[str]) -> List[str]:
        cleaned = [_clean_keyword(item) for item in values]
        deduped = list(dict.fromkeys(cleaned))
        if len(deduped) != len(cleaned):
            raise ValueError("Comparisons must use distinct keywords.")
        return deduped

    @field_validator("country")
    @classmethod
    def validate_country(cls, value: str) -> str:
        code = str(value or "").upper()
        if code not in COUNTRIES:
            raise ValueError("Unsupported country code.")
        return code


class KeywordRequest(BaseModel):
    keyword: str
    country: str = "US"
    timeframe: str = "today 12-m"
    language: str = "en-US"

    @field_validator("keyword")
    @classmethod
    def validate_keyword(cls, value: str) -> str:
        return _clean_keyword(value)

    @field_validator("country")
    @classmethod
    def validate_country(cls, value: str) -> str:
        code = str(value or "").upper()
        if code not in COUNTRIES:
            raise ValueError("Unsupported country code.")
        return code


class RelatedRequest(BaseModel):
    keywords: List[str] = Field(min_length=1, max_length=5)
    country: str = "US"
    timeframe: str = "today 12-m"
    language: str = "en-US"

    @field_validator("keywords")
    @classmethod
    def validate_keywords(cls, values: List[str]) -> List[str]:
        cleaned = [_clean_keyword(item) for item in values]
        if len(set(cleaned)) != len(cleaned):
            raise ValueError("Comparisons must use distinct keywords.")
        return cleaned

    @field_validator("country")
    @classmethod
    def validate_country(cls, value: str) -> str:
        code = str(value or "").upper()
        if code not in COUNTRIES:
            raise ValueError("Unsupported country code.")
        return code


class CompareRequest(BaseModel):
    keywords: List[str] = Field(min_length=2, max_length=5)
    country: str = "US"
    timeframe: str = "today 12-m"
    language: str = "en-US"

    @field_validator("keywords")
    @classmethod
    def validate_keywords(cls, values: List[str]) -> List[str]:
        cleaned = [_clean_keyword(item) for item in values]
        if len(set(cleaned)) != len(cleaned):
            raise ValueError("Comparisons must use distinct keywords.")
        return cleaned

    @field_validator("country")
    @classmethod
    def validate_country(cls, value: str) -> str:
        code = str(value or "").upper()
        if code not in COUNTRIES:
            raise ValueError("Unsupported country code.")
        return code


class NormalizedResponse(BaseModel):
    ok: bool = True
    provider: str
    source: str
    cached: bool = False
    collected_at: str
    notice: str
    data: dict
    error: Optional[str] = None
