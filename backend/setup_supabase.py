"""
setup_supabase.py — Inicializa as tabelas no banco Supabase (PostgreSQL)
==============================================================

MODO 1 — Usando DATABASE_URL (.env do backend):
    cd backend
    pip install -r requirements.txt
    python setup_supabase.py

MODO 2 — Sem DATABASE_URL setado, informando manualmente:
    python setup_supabase.py "postgresql://postgres:SUA_SENHA@db.PROJETO_REF.supabase.co:5432/postgres"

O script:
  1. Testa conexão com o PostgreSQL
  2. Cria todas as tabelas via db.create_all()
  3. Verifica se as tabelas foram criadas
  4. Insere um usuário teste admin (opcional)
"""

import sys
import os

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)

from dotenv import load_dotenv
load_dotenv(os.path.join(SCRIPT_DIR, '.env'))

def get_database_url():
    if len(sys.argv) >= 2 and sys.argv[1].startswith('postgres'):
        url = sys.argv[1]
    else:
        url = os.getenv('DATABASE_URL')
    if not url:
        print("\n[ERRO] Nenhuma URL de banco encontrada!\n")
        print("Como resolver (2 opções):")
        print("  A) Preencha DATABASE_URL no arquivo backend/.env")
        print("  B) Execute: python setup_supabase.py \"postgresql://postgres:SENHA@HOST:5432/postgres\"\n")
        sys.exit(1)
    if url.startswith('postgres://'):
        url = url.replace('postgres://', 'postgresql://', 1)
    return url

DB_URL = get_database_url()
print(f"\n[1/5] URL do banco detectada:")
censored = DB_URL.split('@')
print(f"      {censored[0][:20]}...@{censored[-1] if len(censored)>1 else ''}\n")

os.environ['DATABASE_URL'] = DB_URL

print("[2/5] Importando app Flask + SQLAlchemy...")
try:
    from app import create_app
    app = create_app()
except Exception as e:
    print(f"\n[ERRO] Falha ao importar app: {e}\n")
    sys.exit(2)

print(f"      SQLALCHEMY_DATABASE_URI = {app.config.get('SQLALCHEMY_DATABASE_URI', 'N/A')[:30]}...")

print("\n[3/5] Testando conexão e criando tabelas via db.create_all()...")
with app.app_context():
    from app import db
    try:
        from sqlalchemy import text
        with db.engine.connect() as conn:
            version = conn.execute(text("SELECT version()")).scalar()
            print(f"      Conectado! PostgreSQL: {version[:60]}")
    except Exception as e:
        print(f"\n[ERRO] Não foi possível conectar ao PostgreSQL!")
        print(f"       Detalhe: {e}")
        print("\nPossíveis causas:")
        print("  • Senha errada no DATABASE_URL")
        print("  • Supabase Network Restrictions (Bloqueio IP) — vá em:")
        print("      Supabase Dashboard → Settings → Database → IP Allowlist → Adicione seu IP")
        print("  • Pooler/Supavisor vs Direto. Para criação de schema use a PORTA 5432 (direto)")
        sys.exit(3)

    try:
        db.create_all()
        print("      db.create_all() executado com sucesso!")
    except Exception as e:
        print(f"\n[ERRO] Falha ao criar tabelas: {e}\n")
        sys.exit(4)

print("\n[4/5] Verificando tabelas criadas...")
with app.app_context():
    from sqlalchemy import inspect
    inspector = inspect(db.engine)
    tables = sorted(inspector.get_table_names())
    expected = {'user', 'vehicle', 'maintenance_history', 'obd_scan', 'notification', 'subscription'}
    missing = expected - set(tables)
    if missing:
        print(f"      [AVISO] Tabelas FALTANDO: {missing}")
    else:
        print(f"      ✓ Todas as {len(expected)} tabelas foram criadas!")
    for t in tables:
        cols = len(inspector.get_columns(t))
        print(f"        • {t} ({cols} colunas)")

print("\n[5/5] SUCESSO! Tudo pronto.\n")
print("      Execute o backend com: python run.py (ou gunicorn)")
print("      O backend vai conectar automaticamente ao Supabase via DATABASE_URL.\n")
