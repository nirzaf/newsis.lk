"""Read-only deployment verification. Compare full log counts, never sampled spans."""
import http.client
import json
import os
import re
import time


def count(workspace, key, start, end, **fields):
    filters = [dict(key=k,type="string",operation="eq",value=v) for k,v in fields.items()]
    parameters = dict(datasets=["newsis-production"], filters=filters, filterCombination="and",
                      calculations=[{"operator":"count"}])
    body = dict(view="calculations",timeframe={"from":start,"to":end},parameters=parameters)
    conn = http.client.HTTPSConnection("logs.newsis.lk",timeout=30)
    try:
        conn.request("POST",f"/api/v1/telemetry/{workspace}/query",json.dumps(body),
                     {"Authorization":"Bearer "+key,"Content-Type":"application/json"})
        response = conn.getresponse()
        if response.status != 200:
            raise SystemExit("Telemetry query failed "+str(response.status))
        data = json.load(response)
        rows = data["calculations"][0]["aggregates"]
        return sum(row["value"] for row in rows)
    finally:
        conn.close()


if __name__ == "__main__":
    workspace = os.environ["NEWSIS_WORKSPACE"]
    key = os.environ["NEWSIS_READ_KEY"]
    if not re.fullmatch("[a-zA-Z0-9_-]+",workspace) or not key.startswith("llk_"):
        raise SystemExit("Set workspace and read-only query key")
    start = int(time.time()*1000)
    for delay in (10,20,35,50,65,70):
        time.sleep(delay)
        if count(workspace,key,start-300000,int(time.time()*1000),signal="event",operation="deployment",
                 **{"git.commit.sha":os.environ["GITHUB_SHA"]}):
            break
    else:
        raise SystemExit("Deployment marker missing")
    time.sleep(max(0, start/1000+65-time.time()))
    rates = []
    for a,b in [(start-360000,start-300000),(start,start+60000)]:
        fields = {"signal":"event","service.name":"newsis-medusa"}
        total = count(workspace,key,a,b,**fields)
        if total < 100:
            print("::notice::Insufficient Medusa traffic for a reliable comparison. Marker verified.")
            raise SystemExit(0)
        rates.append(count(workspace,key,a,b,outcome="error",**fields)/total)
    print("Observed Medusa event error fractions",rates)
    if rates[1] > rates[0]+.01:
        raise SystemExit("Medusa event error fraction increased by over one percentage point")
