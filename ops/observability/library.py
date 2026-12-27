"""Generate, or explicitly publish missing NEWSIS dashboards and unarmed rules."""
import argparse
import http.client
import json
import os
import re
from pathlib import Path


def query(stage, service, op, calc="count", outcome=None):
    filters = {"signal": "event"}
    if service:
        filters["service.name"] = "newsis-" + service
    if op:
        filters["operation"] = op
    if outcome:
        filters["outcome"] = outcome
    calculation = {"operator": calc.split(":")[0]}
    if ":" in calc:
        calculation.update(key=calc.split(":")[1], keyType="number")
    return dict(view="calculations", datasets=["newsis-"+stage], range={"kind":"relative","ms":3600000},
                filters=[dict(key=k,type="string",operation="eq",value=v) for k,v in filters.items()],
                filterCombination="and", calculations=[calculation], groupBys=[])


def library(stage):
    dashboards, rules = [], []
    def board(name, service, rows):
        widgets = []
        for title, op, *rest in rows:
            widgets.append(dict(title=title,type="timeseries",width=6,query=query(stage,service,op,*rest)))
        dashboards.append(dict(name=f"NEWSIS {stage} / {name}",widgets=widgets,
                               defaultRange={"kind":"relative","ms":3600000}))

    board("Executive Overview",None,[
        ("Storefront probe failures","availability","count","error"),
        ("Observed errors",None,"count","error"),("Deployment markers","deployment"),
        ("Checkout errors","checkout","count","error"),("Payment errors","payment","count","error"),
        ("Sync errors","sync","count","error"),("Server error %","server_rate","max:reading")])
    board("Storefront Performance","storefront",[
        ("LCP p95 ms","lcp","p95:reading"),("INP p95 ms","inp","p95:reading"),("CLS p95","cls","p95:reading"),
        ("SSR p95 ms","ssr","p95:duration_ms"),("Product p95 ms","product","p95:duration_ms"),
        ("Exceptions","exception"),("Rejections","rejection"),("Cache hits","cache_hit"),("Network loads","cache_miss")])
    board("Commerce Operations","medusa",[
        ("Order endpoint calls","order"),("Payment errors","payment","count","error"),
        ("Checkout errors","checkout","count","error"),("Refund errors","refund","count","error"),
        ("Inventory errors","inventory","count","error"),("API p95 ms","api","p95:duration_ms"),
        ("Subscriber errors","subscriber","count","error")])
    board("ERPNext Synchronisation",None,[
        ("Catalog successful runs","catalog","count","ok"),("Catalog failures","catalog","count","error"),
        ("Order reconciliation age seconds","last_sync","max:reading"),("Reconciliation issues","reconciliation","count","error"),
        ("Waiting jobs","queue_depth","max:reading"),("Age at start (s)","queue_age","max:reading"),
        ("Retries","retry"),("Stock conflicts","stock_conflict"),("ERP API p95 ms","erp_api","p95:duration_ms")])
    board("Infrastructure Health","infrastructure",[
        ("CPU %","cpu","avg:reading"),("RAM %","memory","avg:reading"),("Disk %","disk","max:reading"),
        ("Earliest certificate expiry (days)","certificate","min:reading"),
        ("Storefront latency ms","availability","p95:duration_ms"),("API health failures","commerce_api","count","error"),
        ("Database failures","postgres","count","error"),("Worker failures","worker","count","error")])
    board("Field Sales","field-sales",[
        ("Pending per report","pending","max:reading"),("Sync errors","sync","count","error"),
        ("Invoice errors","invoice","count","error"),("Print errors","print","count","error"),
        ("Collection errors","payment","count","error"),("Return errors","return","count","error"),
        ("Exceptions","exception")])

    def rule(name, op, threshold, calc="max:reading", window=5, consecutive=1, service="infrastructure",
             severity="warning", outcome=None, no_data="skip"):
        rules.append(dict(name=f"NEWSIS {stage} / {name}",query=query(stage,service,op,calc,outcome),
            enabled=False, severity=severity, comparator="gt", threshold=threshold, windowMinutes=window,
            evaluationIntervalMinutes=max(1,window//5),consecutiveBreaches=consecutive,consecutiveHealthy=2,
            noData=no_data,renotifyMinutes=60,destinationIds=[]))

    rule("Website down twice","availability",1,severity="critical",window=5)
    rule("Loglane probe down twice","dashboard",1,severity="critical",window=5)
    rule("Checkout stock unavailable","checkout",0,"count",service="checkout-stock",severity="critical",outcome="error")
    rule("Repeated payment API errors","payment",2,"count",5,2,"medusa","critical","error")
    rules[-1]["query"]["filters"].append(dict(key="error.type",type="string",operation="eq",value="payment"))
    rule("Order sync stopped","last_sync",1800,window=5,service="sync-orders",severity="critical",no_data="alert")
    for title,op in [("Database down","postgres"),("Worker down","worker")]:
        rule(title,op,0,"count",severity="critical",outcome="error")
    rule("Disk critical","disk",90,severity="critical",window=5)
    rule("Disk warning","disk",80,window=5)
    rule("Sustained server errors","server_rate",1,window=5,service="medusa")
    rule("Slow API p95 ms","api_p95",1500,window=5,service="medusa")
    for op in ("cpu","memory"):
        rule(op+" high",op,85,"avg:reading",10)
    rule("Order sync delayed","last_sync",900,service="sync-orders")
    rule("Queue backlog","queue_depth",25,consecutive=3,service="sync-bridge")
    rule("Repeated exceptions","exception",4,"count",5,service=None)
    rule("Certificate expiring","certificate",0,"count",outcome="error",window=5)
    blocked = ["*password*", "*token*", "*cookie*", "*secret*", "*authorization*", "*session*",
               "*email*", "*phone*", "*address*", "*customer*", "*card*", "*bank*", "*latitude*",
               "*longitude*", "*gps*", "db.statement", "db.query.*", "url.*", "http.request.*",
               "http.response.header.*", "exception.message", "exception.stacktrace", "body.*", "body"]
    dataset = dict(slug="newsis-"+stage, scrub=True, aiContent=False,
                   rules=[dict(name="Remove unsafe fields", action="remove", when=[], keys=blocked)])
    return dict(dataset=dataset,dashboards=dashboards,rules=rules)


def publish(spec):
    workspace = os.environ["NEWSIS_WORKSPACE"]
    key = os.environ["NEWSIS_LIBRARY_KEY"]
    if not re.fullmatch("[a-zA-Z0-9_-]+",workspace) or not key.startswith("llk_"):
        raise SystemExit("Invalid management configuration")
    def request(path,body=None):
        conn = http.client.HTTPSConnection("logs.newsis.lk", timeout=10)
        try:
            conn.request("POST" if body else "GET",path,json.dumps(body) if body else None,
                         {"Authorization":"Bearer "+key,"Content-Type":"application/json"})
            response = conn.getresponse()
            if response.status not in (200,201):
                raise SystemExit("Library request failed "+str(response.status))
            return json.load(response)
        finally:
            conn.close()
    dataset = spec["dataset"]
    path = f"/api/v1/datasets/{workspace}"
    if dataset["slug"] not in {d["slug"] for d in request(path)["datasets"]}:
        request(path,dataset)
    live = request(path+"/"+dataset["slug"])
    rule = dataset["rules"][0]
    if not live["enabled"] or not live["scrub"] or live["aiContent"] or not any(
        r["enabled"] and r["action"]=="remove" and not r["when"]
        and set(rule["keys"]).issubset(r["keys"]) for r in live["rules"]
    ):
        raise SystemExit("Review existing dataset rules before publishing")
    for kind,path in [("dashboards",f"/api/v1/dashboards/{workspace}"),("rules",f"/api/v1/alerts/{workspace}/rules")]:
        def names():
            return {entry["name"] for entry in request(path)[kind]}
        existing = names()
        for item in spec[kind]:
            if item["name"] not in existing:
                request(path,item)
        if not names().issuperset(item["name"] for item in spec[kind]):
            raise SystemExit("Read-back mismatch")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", choices=["development","training","staging","production"])
    parser.add_argument("file",type=Path)
    parser.add_argument("--publish",action="store_true")
    args = parser.parse_args()
    spec = library(args.stage)
    args.file.write_text(json.dumps(spec,indent=2))
    if args.publish:
        publish(spec)
