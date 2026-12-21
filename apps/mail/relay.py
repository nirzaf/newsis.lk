"""Authenticated on-host Docker relay. Never publish ports or log bodies."""
import asyncio
import base64
from email import message_from_bytes, policy
import hashlib
import logging
from pathlib import Path
import re
from secrets import compare_digest

from aiohttp import web, ClientSession, ClientTimeout
from aiosmtpd.smtp import SMTP, AuthResult, LoginPassword

SENDER = "mail@newsis.lk"
URL = "https://mailserver.gbschool.cc/api/v1/emails"
LIMIT = 20 * 1024 * 1024


def secret(name):
    value = Path("/run", name).read_text().strip()
    if len(value) < 24:
        raise ValueError("Missing relay configuration")
    return value


def unpack(raw):
    msg = message_from_bytes(raw, policy=policy.default)
    data = {"subject": str(msg.get("Subject") or "Newsis")}
    for typ in ("plain", "html"):
        part = msg.get_body(preferencelist=(typ,))
        if part:
            data["text" if typ == "plain" else "html"] = part.get_content()
    for part in msg.walk():
        if part.is_multipart() or not (part.get_filename() or part.get_content_disposition() == "attachment"):
            continue
        data.setdefault("attachments", []).append({
            "filename": part.get_filename() or "attachment",
            "content": base64.b64encode(part.get_payload(decode=True)).decode()
        })
    return str(msg.get("Message-ID") or hashlib.sha256(raw).hexdigest()), data


async def send(to, key, content):
    if not re.fullmatch(r"[^@\s<>,;]+@[^@\s<>,;]+", to) or not (content.get("text") or content.get("html")):
        raise ValueError("Invalid message")
    payload = {k: v for k, v in content.items() if k in ("subject", "text", "html", "attachments") and v}
    payload.update({"from": SENDER, "to": to})
    headers = {"Authorization": "Bearer " + secret("key"),
               "Idempotency-Key": hashlib.sha256((key + ":" + to).encode()).hexdigest()}
    async with ClientSession(timeout=ClientTimeout(total=20)) as client:
        async with client.post(URL, headers=headers, json=payload, allow_redirects=False) as response:
            if response.status not in (200, 201, 202):
                logging.error("Mail upstream status %s", response.status)
                raise RuntimeError("Mail submission failed")
            result = (await response.json())["emailId"]
            if not result:
                raise RuntimeError("Missing receipt")
            return result


class ERP:
    def auth(self, server, session, envelope, mechanism, credentials):
        ok = (isinstance(credentials, LoginPassword) and credentials.login == SENDER.encode()
              and compare_digest(credentials.password, secret("erp-pass").encode()))
        return AuthResult(success=ok, handled=False)

    async def handle_DATA(self, server, session, envelope):
        try:
            key, content = unpack(envelope.original_content)
            for to in envelope.rcpt_tos:
                await send(to, "erp:" + key, content)
            return "250 Accepted"
        except Exception as error:
            logging.error("ERP relay failure %s", type(error).__name__)
            return "451 Delivery failed, retry later"


async def commerce(request):
    if not compare_digest(request.headers.get("Authorization", "").encode(),
                          ("Bearer " + secret("commerce-pass")).encode()):
        raise web.HTTPUnauthorized()
    try:
        data = await request.json()
        receipt = await send(data["to"], "commerce:" + data["key"], data["content"])
        return web.json_response({"id": receipt})
    except Exception as error:
        logging.error("Commerce relay failure %s", type(error).__name__)
        raise web.HTTPBadGateway() from None


async def main():
    for name in ("erp-pass", "commerce-pass", "key"):
        secret(name)
    logging.getLogger("mail.log").setLevel(logging.CRITICAL)
    handler = ERP()
    loop = asyncio.get_running_loop()
    # Private single-host Docker networks only. Upstream always uses HTTPS.
    smtp = await loop.create_server(lambda: SMTP(handler, authenticator=handler.auth,
        auth_required=True, auth_require_tls=False, data_size_limit=LIMIT), "0.0.0.0", 2525)
    app = web.Application(client_max_size=LIMIT)
    app.router.add_post("/send", commerce)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    await web.TCPSite(runner, "0.0.0.0", 8080).start()
    await smtp.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
