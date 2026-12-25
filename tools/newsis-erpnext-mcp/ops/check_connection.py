"""Run read-only checks against an explicitly selected local MCP launcher."""

import asyncio
import json
import sys

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def main(command):
    async with stdio_client(StdioServerParameters(command=command)) as (r, w):
        async with ClientSession(r, w) as client:
            hello = await client.initialize()
            tools = (await client.list_tools()).tools
            print(hello.serverInfo.name, hello.serverInfo.version, len(tools), "tools", flush=True)
            assert hello.serverInfo.name == "newsis-erpnext"
            writable = {t.name for t in tools if not t.annotations.readOnlyHint}
            assert writable == {
                "request_retail_price",
                "request_stock_count",
                "apply_approved_request",
            }

            async def read(name, **args):
                assert name not in writable
                result = await client.call_tool(name, args)
                data = json.loads(result.content[0].text)
                if result.isError or not data.get("ok"):
                    raise RuntimeError(name + " " + data.get("error", "error"))
                return data["data"]

            identity = await read("connection_status")
            assert "System Manager" in identity["roles"] and not identity["inventory_submission"]
            print(
                "Admin authenticated,",
                len(identity["roles"]),
                "roles, separate approver:",
                identity["approver"] != identity["account"],
                flush=True,
            )
            assert (
                "System Manager" in (await read("user_access", email=identity["approver"]))["roles"]
            )
            sku = "N080"
            products = await read("list_products", sku=sku)
            assert len(products) == 1 and products[0]["item_code"] == sku
            prices = await read("retail_prices", sku=sku)
            bins = await read("stock_balances", sku=sku, warehouse="FINISHED GOODS STORES - NCH")
            print(
                sku,
                "retail cents:",
                [p["price_cents"] for p in prices],
                "finished goods Pcs:",
                [b["actual_qty"] for b in bins],
                flush=True,
            )
            assert prices and bins and await read("list_warehouses")
            await read("find_customers", prefix="Newsis", limit=1)
            events = await read("audit_history", limit=25)
            assert any(e["tool"] == "retail_prices" and e["outcome"] == "ok" for e in events)
            print("Read-only checks and audit passed")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))
