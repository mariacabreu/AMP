import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dotenv import load_dotenv
load_dotenv()

from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL

REF = "rbjomrfxdfdhodblssff"
USER_RAW = "postgres"
PWD = "AMP@Supabase2026!Segura"

poolers = [
    ("us-west-1", "aws-0-us-west-1.pooler.supabase.com", 6543),
    ("us-west-2", "aws-0-us-west-2.pooler.supabase.com", 6543),
    ("us-east-1", "aws-0-us-east-1.pooler.supabase.com", 6543),
    ("sa-east-1", "aws-0-sa-east-1.pooler.supabase.com", 6543),
    ("pooler_gen", "pooler.supabase.com", 6543),
]

for reg, host, port in poolers:
    for sep in [".", "@"]:
        user_db = f"postgres{sep}{REF}"
        uri = URL.create(
            drivername="postgresql+psycopg2",
            username=user_db,
            password=PWD,
            host=host,
            port=port,
            database="postgres",
            query={"sslmode": "require"},
        )
        try:
            eng = create_engine(uri.render_as_string(hide_password=False), connect_args={"connect_timeout": 8})
            with eng.connect() as c:
                v = c.execute(text("SELECT version()")).scalar()
            print(f"[OK] region={reg} user_sep='{sep}' host={host} :: PostgreSQL conectado!")
            print(f"     URI: {uri.render_as_string(hide_password=True)}")
            print(f"     VERSION: {v[:80]}")
            sys.exit(0)
        except Exception as e:
            msg = str(e).splitlines()[0]
            print(f"[FALHA] region={reg} user_sep='{sep}' host={host} :: {msg[:100]}")

print("\nNenhuma combinacao funcionou. Copie a URI do pooler no botao Connect (canto superior direito).")
