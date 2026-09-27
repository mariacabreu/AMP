import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dotenv import load_dotenv
load_dotenv()
import mercadopago
from datetime import datetime, timedelta, timezone

tk = os.getenv("MERCADOPAGO_ACCESS_TOKEN", "")
sdk = mercadopago.SDK(tk)

br_tz = timezone(timedelta(hours=-3))
futuro = datetime.now(br_tz) + timedelta(hours=1, minutes=5)
sd = futuro.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "-03:00"
sd_utc = futuro.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

payloads = [
    ("BR +1h MLB payer=demo@amp.com", {
        "site_id": "MLB",
        "reason": "Assinatura AMP - Plano Mensal",
        "external_reference": f"amp-{int(datetime.now().timestamp())}",
        "payer_email": "demo@amp.com",
        "auto_recurring": {
            "frequency": 1,
            "frequency_type": "months",
            "transaction_amount": 14.90,
            "currency_id": "BRL",
            "start_date": sd,
        },
        "payment_methods_allowed": {
            "payment_types": [
                {"id": "credit_card"}, {"id": "debit_card"},
                {"id": "pix"}, {"id": "ticket"}
            ]
        },
        "back_url": "https://amp.app/mp-return",
        "status": "pending",
    }),
    ("UTC +1h", {
        "site_id": "MLB",
        "reason": "Assinatura AMP - Plano Mensal",
        "external_reference": f"amp-utc-{int(datetime.now().timestamp())}",
        "payer_email": "demo@amp.com",
        "auto_recurring": {
            "frequency": 1,
            "frequency_type": "months",
            "transaction_amount": 14.90,
            "currency_id": "BRL",
            "start_date": sd_utc,
        },
        "payment_methods_allowed": {
            "payment_types": [
                {"id": "credit_card"}, {"id": "debit_card"},
                {"id": "pix"}, {"id": "ticket"}
            ]
        },
        "back_url": "https://amp.app/mp-return",
        "status": "pending",
    }),
]

for name, payload in payloads:
    try:
        r = sdk.preapproval().create(payload)
        status = r.get("status", "?")
        resp = r.get("response", {})
        if status < 400 and resp.get("id"):
            print(f"[OK] {name}")
            print(f"     start_date = {payload['auto_recurring']['start_date']}")
            print(f"     preapproval_id = {resp.get('id')}")
            print(f"     init_point = {resp.get('init_point') or resp.get('sandbox_init_point')}")
            break
        else:
            msg = resp.get("message") or str(resp)[:300]
            print(f"[FALHA] {name}: HTTP {status}")
            print(f"        msg: {msg}")
            print(f"        start_date usado: {payload['auto_recurring']['start_date']}")
    except Exception as e:
        print(f"[EXCEPTION] {name}: {type(e).__name__}: {e}")
