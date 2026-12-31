"""TON-кабинет: баланс, отправка, получение, NFT, домены, история.
Ключи остаются в кошельке пользователя, сервер их не видит."""
import asyncio
import base64
import io
import os
from pathlib import Path

import httpx
import segno
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pytoniq_core import Address, begin_cell

STATIC = Path(__file__).parent / "static"
PUBLIC_URL = os.getenv("PUBLIC_URL", "").rstrip("/")
TONAPI_KEY = os.getenv("TONAPI_KEY", "")

app = FastAPI(title="TON cabinet")


async def tonapi(path: str, testnet: bool, **params):
    base = "https://testnet.tonapi.io" if testnet else "https://tonapi.io"
    headers = {"Authorization": f"Bearer {TONAPI_KEY}"} if TONAPI_KEY else {}
    async with httpx.AsyncClient(timeout=20) as client:
        for attempt in range(4):
            try:
                r = await client.get(base + path, params=params, headers=headers)
            except httpx.HTTPError:
                raise HTTPException(502, "TonAPI не отвечает")
            if r.status_code != 429:  # 429 = слишком часто, ждём и повторяем
                break
            await asyncio.sleep(1.5 * (attempt + 1))
    if r.status_code != 200:
        raise HTTPException(502, f"Ошибка TonAPI: {r.status_code}")
    return r.json()


def parse_address(value: str) -> Address:
    try:
        return Address(value)
    except Exception:
        raise HTTPException(400, "Неверный адрес")


def friendly(addr: Address, testnet: bool, bounceable: bool = False) -> str:
    return addr.to_str(is_user_friendly=True, is_url_safe=True,
                       is_bounceable=bounceable, is_test_only=testnet)


@app.get("/tonconnect-manifest.json")
def manifest(request: Request):
    url = PUBLIC_URL or str(request.base_url).rstrip("/")
    return {"url": url, "name": "My TON Cabinet", "iconUrl": f"{url}/static/icon.png"}


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")


@app.get("/api/wallet")
async def wallet(address: str, testnet: bool = False):
    addr = parse_address(address)
    data = await tonapi(f"/v2/accounts/{addr.to_str(False)}", testnet)
    return {"address": friendly(addr, testnet), "balance": str(data.get("balance", 0))}


@app.get("/api/nfts")
async def nfts(address: str, testnet: bool = False):
    addr = parse_address(address)
    data = await tonapi(f"/v2/accounts/{addr.to_str(False)}/nfts", testnet,
                        limit=1000, indirect_ownership="true")
    items, domains = [], []
    for nft in data.get("nft_items", []):
        if nft.get("trust") == "blacklist":  # спам и скам не показываем
            continue
        if nft.get("dns"):
            domains.append(nft["dns"])
            continue
        previews = nft.get("previews") or []
        image = next((p["url"] for p in previews if p.get("resolution") == "500x500"),
                     previews[-1]["url"] if previews else "")
        items.append({
            "name": (nft.get("metadata") or {}).get("name") or "Без названия",
            "collection": (nft.get("collection") or {}).get("name") or "",
            "image": image,
        })
    return {"nfts": items, "domains": sorted(domains)}


@app.get("/api/history")
async def history(address: str, testnet: bool = False):
    addr = parse_address(address)
    data = await tonapi(f"/v2/accounts/{addr.to_str(False)}/events", testnet, limit=20)
    result = []
    for event in data.get("events", []):
        if event.get("is_scam"):
            continue
        for action in event.get("actions", []):
            preview = action.get("simple_preview") or {}
            result.append({
                "time": event.get("timestamp"),
                "title": preview.get("name") or action.get("type", ""),
                "text": preview.get("description", ""),
                "ok": action.get("status") == "ok",
            })
    return result


@app.get("/api/prepare")
async def prepare(to: str, comment: str = Query("", max_length=500), testnet: bool = False):
    """Проверяет получателя (адрес или домен .ton) и упаковывает комментарий."""
    to = to.strip()
    if to.lower().endswith((".ton", ".t.me")):
        data = await tonapi(f"/v2/dns/{to.lower()}/resolve", testnet)
        raw = (data.get("wallet") or {}).get("address")
        if not raw:
            raise HTTPException(400, "К этому домену не привязан кошелёк")
        address = friendly(parse_address(raw), testnet)
    else:
        parsed = parse_address(to)
        if ":" in to:  # «сырой» формат 0:abc...
            address = friendly(parsed, testnet)
        else:
            if parsed.is_test_only and not testnet:
                raise HTTPException(400, "Это адрес тестовой сети")
            address = to  # оставляем как есть, вместе с флагом bounceable
    payload = None
    if comment:
        cell = begin_cell().store_uint(0, 32).store_snake_string(comment).end_cell()
        payload = base64.b64encode(cell.to_boc()).decode()
    return {"address": address, "payload": payload}


@app.get("/api/qr")
def qr(text: str = Query(..., max_length=200)):
    buf = io.BytesIO()
    segno.make(text, error="m").save(buf, kind="svg", scale=6, border=3,
                                     dark="#000", light="#fff")
    return Response(buf.getvalue(), media_type="image/svg+xml")


app.mount("/static", StaticFiles(directory=STATIC), name="static")
