"""Only these tools, inputs and ERP roles are exposed to the MCP client."""

from dataclasses import dataclass

from jsonschema import Draft202012Validator

from .erp import require


def integer(low=0, high=1_000_000_000):
    return {"type": "integer", "minimum": low, "maximum": high}


def string(pattern, limit=140):
    return {"type": "string", "minLength": 1, "maxLength": limit, "pattern": pattern}


SKU = string(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
WAREHOUSE = string(r"^[A-Za-z0-9][A-Za-z0-9 .()/-]* - NCH$")
REF = {"request_id": string(r"^[0-9a-f]{24}$", 24)}
REASON = string(r"^[A-Za-z0-9][A-Za-z0-9 .,/()'-]{7,179}$", 180)
SEARCH = string(r"^[A-Za-z0-9][A-Za-z0-9 .()'-]*$", 60)
PAGE = {"limit": integer(1, 50), "offset": integer(0, 100000)}
ADMIN = {"System Manager"}
SALES = {"Sales Manager", "Sales Master Manager"}
INVENTORY = {"Stock Manager"}
PRICING = {"Item Manager", "Sales Master Manager"}
CATALOG = SALES | INVENTORY | PRICING | {"QTS Catalog Reader"}
OPERATORS = CATALOG | ADMIN | {"Accounts Manager", "Field Sales Manager"}
PRICE = "request_retail_price"
STOCK = "request_stock_count"
APPLY = "apply_approved_request"
STATUS = "request_status"


@dataclass(frozen=True)
class Tool:
    description: str
    roles: set[str]
    required: dict
    optional: dict
    writes: bool = False

    @property
    def schema(self):
        return {
            "type": "object",
            "properties": self.required | self.optional,
            "required": list(self.required),
            "additionalProperties": False,
        }

    def check(self, args):
        require(Draft202012Validator(self.schema).is_valid(args), "invalid_arguments")
        for value in args.values():
            if isinstance(value, str):
                require(value.isprintable() and value == value.strip(), "invalid_arguments")
            else:
                require(type(value) is int, "invalid_arguments")

    def authorize(self, roles):
        require(bool(self.roles & roles), "role_denied")


TOOLS = {
    "connection_status": Tool(
        "Check the authenticated service identity, effective role grants and approval policy.",
        OPERATORS,
        {},
        {},
    ),
    "list_products": Tool(
        "Active ERPNext products. Filter by exact item code or item name prefix. ERP items are not necessarily published online.",
        CATALOG,
        {},
        PAGE | {"sku": SKU, "prefix": SEARCH},
    ),
    "retail_prices": Tool(
        "General RETAIL price records in LKR cents with validity dates. No customer-specific prices.",
        CATALOG,
        {"sku": SKU},
        PAGE,
    ),
    "stock_balances": Tool(
        "Actual, reserved and projected quantities by warehouse. Omitted bins do not imply a balance.",
        INVENTORY | {"Item Manager"},
        {},
        PAGE | {"sku": SKU, "warehouse": WAREHOUSE},
    ),
    "list_warehouses": Tool("Active leaf warehouses for NEWSIS.", INVENTORY, {}, PAGE),
    "find_customers": Tool(
        "Active customer names, groups and territories by name prefix. Excludes contact and identification details.",
        SALES | {"Accounts Manager", "Field Sales Manager"},
        {"prefix": SEARCH},
        PAGE,
    ),
    "user_access": Tool(
        "Inspect one NEWSIS user's enabled status, account type and assigned roles only.",
        ADMIN,
        {"email": string(r"^[a-z0-9][a-z0-9.+_-]*@newsis\.lk$")},
        {},
    ),
    PRICE: Tool(
        "Create an ERPNext ToDo for independent review of one general RETAIL price change. Values are LKR cents. Give a non-sensitive business reason.",
        PRICING,
        {"sku": SKU, "expected_cents": integer(), "new_cents": integer(1), "reason": REASON},
        {},
        True,
    ),
    STOCK: Tool(
        "Request human review of a stock count for one existing Pcs bin. Application saves a draft only. ERPNext submission and OTP remain separate.",
        INVENTORY,
        {
            "sku": SKU,
            "warehouse": WAREHOUSE,
            "expected_qty": integer(),
            "counted_qty": integer(),
            "reason": REASON,
        },
        {},
        True,
    ),
    STATUS: Tool(
        "Check the ERP approver's decision and the application receipt for a request.",
        OPERATORS,
        REF,
        {},
    ),
    APPLY: Tool(
        "Recheck an independent ERP approval and apply the exact change once. This can update RETAIL pricing or create a stock draft. Never submits inventory.",
        PRICING | INVENTORY,
        REF,
        {},
        True,
    ),
    "audit_history": Tool(
        "Recent redacted MCP events in UTC. Tool inputs and ERP documents are excluded.",
        ADMIN,
        {},
        {"limit": integer(1, 50)},
    ),
}
