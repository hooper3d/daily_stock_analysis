from pathlib import Path

from fastapi.testclient import TestClient

from api.app import create_app


def test_browser_security_headers_are_added(tmp_path: Path) -> None:
    response = TestClient(create_app(static_dir=tmp_path / "static")).get("/health")

    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
    assert "sha256-OTmDe7WgtjgMIilotzV0d2mB5vDSMnzdNeB57cgd+xM=" in response.headers["content-security-policy"]
    assert "strict-transport-security" not in response.headers


def test_https_proxy_response_adds_hsts(tmp_path: Path) -> None:
    response = TestClient(create_app(static_dir=tmp_path / "static")).get(
        "/health",
        headers={"X-Forwarded-Proto": "https"},
    )

    assert response.headers["strict-transport-security"].startswith("max-age=31536000")


def test_api_docs_can_be_disabled(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("API_DOCS_ENABLED", "false")
    static_dir = tmp_path / "static"
    static_dir.mkdir()
    (static_dir / "index.html").write_text("mobile app", encoding="utf-8")
    client = TestClient(create_app(static_dir=static_dir))

    assert client.get("/docs").status_code == 404
    assert client.get("/redoc").status_code == 404
    assert client.get("/openapi.json").status_code == 404
