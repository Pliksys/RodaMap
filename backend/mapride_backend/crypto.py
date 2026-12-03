"""Cifrado de datos sensibles en la base de datos (sesiones de Garmin).

AES-256-GCM con una clave derivada (SHA-256) del secreto MAPRIDE_ENCRYPTION_SECRET,
que vive en el gestor de secretos del clúster. Se autentica también el id del
usuario, así un valor cifrado no sirve si se copia a otra fila.
"""

from __future__ import annotations

import hashlib
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

VERSION = b"\x01"


class Cipher:
    def __init__(self, secret: str) -> None:
        self._aes = AESGCM(hashlib.sha256(secret.encode("utf-8")).digest())

    def encrypt(self, plaintext: str, context: str) -> bytes:
        nonce = os.urandom(12)
        return VERSION + nonce + self._aes.encrypt(nonce, plaintext.encode("utf-8"), context.encode("utf-8"))

    def decrypt(self, blob: bytes, context: str) -> str:
        if not blob or blob[:1] != VERSION:
            raise ValueError("Formato cifrado desconocido")
        nonce, ct = blob[1:13], blob[13:]
        return self._aes.decrypt(nonce, ct, context.encode("utf-8")).decode("utf-8")


def token_hash(token: str) -> str:
    """Las sesiones se guardan por su hash: robar la base de datos no da sesiones válidas."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
