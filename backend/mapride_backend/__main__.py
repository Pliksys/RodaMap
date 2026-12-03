"""`python -m mapride_backend`: arranca el servidor (puerto 8080)."""

import uvicorn

from .app import create_app

if __name__ == "__main__":
    uvicorn.run(create_app(), host="0.0.0.0", port=8080, proxy_headers=True, forwarded_allow_ips="*")
