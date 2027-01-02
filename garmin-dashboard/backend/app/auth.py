"""Login mit einem Passwort. Die Sitzung steckt als signiertes Ablaufdatum im Cookie."""

import hashlib
import hmac
import os
import secrets
import threading
import time
from pathlib import Path

COOKIE = "session"
SESSION_SECONDS = 30 * 24 * 3600
MIN_PASSWORD_LENGTH = 12

# Gilt für alle Anfragen zusammen: Absenderadressen lassen sich hinter einem Proxy fälschen.
# Wer schon angemeldet ist, merkt von einer Sperre nichts.
MAX_FAILURES = 10
FAILURE_WINDOW_SECONDS = 300


def _load_secret(path: Path) -> bytes:
    """Zufallswert, der Neustarts übersteht, damit Anmeldungen gültig bleiben."""
    try:
        return path.read_bytes()
    except FileNotFoundError:
        path.parent.mkdir(parents=True, exist_ok=True)
        secret = secrets.token_bytes(32)
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as f:
            f.write(secret)
        return secret


class Auth:
    def __init__(self, password: str, secret_path: Path):
        self._password = hashlib.sha256(password.encode()).digest()
        # Das Passwort geht in den Schlüssel ein: Ein neues Passwort beendet alle Sitzungen.
        self._key = hmac.digest(_load_secret(secret_path), self._password, "sha256")
        self._failures: list[float] = []
        self._lock = threading.Lock()

    def _sign(self, expires: str) -> str:
        return hmac.new(self._key, expires.encode(), "sha256").hexdigest()

    def issue(self) -> str:
        expires = str(int(time.time()) + SESSION_SECONDS)
        return f"{expires}.{self._sign(expires)}"

    def valid(self, token: str | None) -> bool:
        expires, _, signature = (token or "").partition(".")
        if not expires.isascii() or not expires.isdigit() or not signature.isascii():
            return False
        return hmac.compare_digest(signature, self._sign(expires)) and int(expires) > time.time()

    def check_password(self, password: str) -> bool | None:
        """None heißt: zu viele Fehlversuche, das Passwort wurde nicht geprüft."""
        with self._lock:
            now = time.time()
            self._failures = [t for t in self._failures if now - t < FAILURE_WINDOW_SECONDS]
            if len(self._failures) >= MAX_FAILURES:
                return None
            if hmac.compare_digest(hashlib.sha256(password.encode()).digest(), self._password):
                return True
            self._failures.append(now)
            return False
