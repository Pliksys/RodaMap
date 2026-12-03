"""Verificación del token de "Iniciar sesión con Apple".

La app recibe de Apple un `identityToken` (JWT firmado por Apple) y lo manda al
servidor; aquí se comprueba la firma con las claves públicas de Apple, el emisor,
la audiencia (el bundle id de la app) y la caducidad.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

import jwt

APPLE_ISSUER = "https://appleid.apple.com"
APPLE_KEYS_URL = "https://appleid.apple.com/auth/keys"


class InvalidAppleToken(Exception):
    pass


@dataclass(frozen=True)
class AppleIdentity:
    sub: str
    email: str | None


class AppleVerifier(Protocol):
    def __call__(self, identity_token: str) -> AppleIdentity: ...


class AppleTokenVerifier:
    def __init__(self, audience: str, jwks_client: jwt.PyJWKClient | None = None) -> None:
        self.audience = audience
        self.jwks = jwks_client or jwt.PyJWKClient(APPLE_KEYS_URL, cache_keys=True, lifespan=6 * 3600)

    def __call__(self, identity_token: str) -> AppleIdentity:
        try:
            key = self.jwks.get_signing_key_from_jwt(identity_token)
            claims = jwt.decode(
                identity_token,
                key.key,
                algorithms=["RS256"],
                audience=self.audience,
                issuer=APPLE_ISSUER,
                options={"require": ["sub", "exp", "iat"]},
            )
        except jwt.PyJWTError as e:
            raise InvalidAppleToken(str(e)) from e
        email = claims.get("email") if str(claims.get("email_verified", "true")).lower() == "true" else None
        return AppleIdentity(sub=str(claims["sub"]), email=email)
