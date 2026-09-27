import sys, os
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')

REF = ""
PWD = "AMP@Supabase2026!Segura"

from sqlalchemy.engine import URL as SA_URL
from sqlalchemy import create_engine, text

hosts_region = [
    ("sa-east-1", "aws-0-sa-east-1.pooler.supabase.com"),
    ("us-east-1", "aws-0-us-east-1.pooler.supabase.com"),
    ("us-west-2", "aws-0-us-west-2.pooler.supabase.com"),
    ("eu-west-1", "aws-0-eu-west-1.pooler.supabase.com"),
    ("ap-southeast-1", "aws-0-ap-southeast-1.pooler.supabase.com"),
]

# Formatos de user do pooler (variam com versao do Supabase)
user_formats = [
    "postgres." + REF,           # Formato LEGADO (pgbouncer)
    "postgres@" + REF,           # Formato NOVO Supavisor 2024/2025
    REF + ".postgres",           # Variante tenant.user
    "postgres",                  # Fallback se diretamente sem routing por user
]

ports = [6543]

tentativas = []
for region, host in hosts_region:
    for user_format in user_formats:
        for port in ports:
            tentativas.append((
                f"POOLER {region} user={user_format} port={port}",
                SA_URL.create(
                    drivername="postgresql+psycopg2",
                    username=user_format,
                    password=PWD,
                    host=host,
                    port=port,
                    database="postgres",
                )
            ))

# Tambem tenta DB direto com DNS regional
tentativas.append((
    "Direto db.REF.supabase.co:5432",
    SA_URL.create(
        drivername="postgresql+psycopg2",
        username="postgres",
        password=PWD,
        host=f"db.{REF}.supabase.co",
        port=5432,
        database="postgres",
    )
))

total_ok = 0
for label, sa_url in tentativas:
    uri_mostrar = sa_url.render_as_string(hide_password=True)
    try:
        eng = create_engine(
            sa_url,
            pool_pre_ping=True,
            pool_timeout=8,
            connect_args={'connect_timeout': 8, 'sslmode': 'require', 'sslrootcert': ''}
        )
        with eng.connect() as conn:
            row = conn.execute(text(
                "SELECT current_database(), current_user, current_setting('server_version')"
            )).fetchone()
            print("\n============ OK ============")
            print(f"LABEL : {label}")
            print(f"URI   : {uri_mostrar}")
            print(f"DB    : {row[0]}")
            print(f"USER  : {row[1]}")
            print(f"VER   : {row[2]}")
            print("FULL URL COPIAR PARA .env:")
            print(f"DATABASE_URL={sa_url.render_as_string(hide_password=False)}")
            total_ok += 1
            sys.exit(0)
    except Exception as e:
        msg = str(e)[:80]
        print(f"FAIL: {label[:50]:50s} -> {msg}")

print(f"\n\nNenhuma conexao funcionou. Total tentativas: {len(tentativas)}")
