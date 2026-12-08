"""Página de autorización del conector de Claude (HTML sin dependencias)."""

from __future__ import annotations

from html import escape

STYLE = """
:root{color-scheme:dark;--bg:#0f0c1d;--card:#1b1730;--text:#f4f2ff;--dim:#a8a3c4;--accent:#ff7a1a;--danger:#ff5c5c}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:var(--bg);
color:var(--text);font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:16px}
.card{background:var(--card);border-radius:18px;padding:28px 24px;max-width:420px;width:100%}
h1{font-size:22px;margin:0 0 6px}
.brand{font-weight:800;letter-spacing:.02em;color:var(--accent);margin-bottom:18px}
p{color:var(--dim);margin:0 0 14px}
ol{color:var(--dim);padding-left:20px;margin:0 0 18px}
label{display:block;font-size:13px;font-weight:700;color:var(--dim);margin-bottom:6px}
input{width:100%;font-size:30px;letter-spacing:.35em;text-align:center;padding:12px;border-radius:12px;
border:1px solid #3a3456;background:#120f22;color:var(--text);font-variant-numeric:tabular-nums}
button{margin-top:16px;width:100%;padding:14px;border:0;border-radius:12px;background:var(--accent);color:#1a0f05;
font-size:16px;font-weight:800;cursor:pointer}
.error{color:var(--danger);font-weight:600;margin:14px 0 0}
.small{font-size:13px;margin-top:16px}
"""


def page(title: str, body: str) -> str:
    return (
        "<!doctype html><html lang=es><head><meta charset=utf-8>"
        '<meta name=viewport content="width=device-width,initial-scale=1">'
        f"<title>{escape(title)}</title><style>{STYLE}</style></head>"
        f'<body><main class=card><div class=brand>MapRide</div>{body}</main></body></html>'
    )


def authorize_page(client_name: str, hidden: dict[str, str], error: str | None = None) -> str:
    fields = "".join(f'<input type=hidden name="{escape(k)}" value="{escape(v)}">' for k, v in hidden.items())
    err = f'<p class=error role=alert>{escape(error)}</p>' if error else ""
    return page(
        "Conectar con MapRide",
        f"<h1>Conectar {escape(client_name)}</h1>"
        "<p>Podrá <b>leer</b> tus actividades, rutas, entrenos y perfil de MapRide. No podrá cambiar nada.</p>"
        "<ol><li>Abre MapRide en el iPhone.</li><li>Perfil → Cuenta → <b>Conectar con Claude</b>.</li>"
        "<li>Escribe aquí el código de 6 cifras.</li></ol>"
        f'<form method=post action="/oauth/authorize">{fields}'
        "<label for=code>Código de la app</label>"
        '<input id=code name=link_code inputmode=numeric autocomplete=one-time-code pattern="[0-9 ]*" maxlength=7 required autofocus>'
        f"{err}<button type=submit>Permitir</button></form>"
        '<p class=small>El código caduca a los 5 minutos. Puedes revocar la conexión cuando quieras desde la app.</p>',
    )


def error_page(message: str) -> str:
    return page("Error", f"<h1>No se puede conectar</h1><p>{escape(message)}</p>")
