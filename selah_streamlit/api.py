"""Requests to SELAH's server. The server checks who may do what, every time."""

import time
from typing import Any

import requests
from urllib3.exceptions import NewConnectionError

COOKIE = "selah_session"


class ApiError(Exception):
    def __init__(self, message: str, status: int = 0):
        super().__init__(message)
        self.status = status


class Api:
    def __init__(self, url: str, token: str | None):
        self.url = url
        self.token = token

    def _send(self, method: str, path: str, timeout: int = 30, **kwargs):
        headers = {"Cookie": f"{COOKIE}={self.token}"} if self.token else {}
        end = time.monotonic() + 15
        while True:
            try:
                answer = requests.request(
                    method, self.url + path, headers=headers, timeout=timeout, **kwargs
                )
                break
            except requests.ConnectionError as err:
                # The server restarts once, when the models have been downloaded.
                # Only what never reached it is sent again.
                refused = isinstance(
                    getattr(err.args[0], "reason", None), NewConnectionError
                )
                if not refused or time.monotonic() > end:
                    raise ApiError("The SELAH server does not answer.") from err
                time.sleep(0.3)
            except requests.RequestException as err:
                raise ApiError("The SELAH server does not answer.") from err
        if answer.ok:
            return answer
        try:
            message = answer.json()["message"]
        except (ValueError, KeyError, TypeError):
            message = "Something went wrong on the server."
        raise ApiError(message, answer.status_code)

    def get(self, path: str, **params) -> Any:
        return self._send("GET", path, params=params).json()

    def file(self, path: str, **params) -> bytes:
        return self._send("GET", path, timeout=120, params=params).content

    def send(self, method: str, path: str, body: dict | None = None) -> Any:
        answer = self._send(method, path, json=body or {})
        return answer.json() if answer.content else None

    def upload(self, name: str, stream) -> Any:
        return self._send(
            "POST", "/recordings", timeout=600, files={"file": (name, stream)}
        ).json()

    def sign_in(self, path: str, body: dict) -> dict:
        """Signs in, or creates the first account, and keeps the session."""
        answer = self._send("POST", path, json=body)
        self.token = answer.cookies[COOKIE]
        return answer.json()
