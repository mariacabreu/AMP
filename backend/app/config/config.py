import os
import urllib.parse
from dotenv import load_dotenv

load_dotenv()


def _build_safe_db_uri(raw_url):
    """Constrói URI de banco segura para senhas com @/!@# e outros chars especiais.
    Evita bugs de URL-encoding ambíguo no DATABASE_URL.
    """
    if not raw_url:
        return None
    url = raw_url.strip()
    # Ajuste Supabase/Heroku: 'postgres://' → 'postgresql://'
    if url.startswith('postgres://'):
        url = 'postgresql://' + url[len('postgres://'):]

    # Parse com urllib e desconta o username/password
    try:
        from sqlalchemy.engine import URL as SA_URL
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme and parsed.hostname:
            drivername = parsed.scheme
            # SQLAlchemy 2.1+ passou a usar 'psycopg' (v3) como driver padrao de
            # 'postgresql://'. O projeto instala apenas psycopg2-binary, entao
            # forca o dialeto psycopg2 para evitar ModuleNotFoundError no boot.
            if drivername.startswith('postgres'):
                drivername = 'postgresql+psycopg2'
            username = urllib.parse.unquote(parsed.username) if parsed.username else None
            password = urllib.parse.unquote(parsed.password) if parsed.password else None
            host = parsed.hostname
            port = parsed.port
            database = parsed.path.lstrip('/') if parsed.path else None
            query = dict(urllib.parse.parse_qsl(parsed.query)) if parsed.query else {}
            return SA_URL.create(
                drivername=drivername,
                username=username,
                password=password,
                host=host,
                port=port,
                database=database,
                query=query,
            ).render_as_string(hide_password=False)
    except Exception as e:
        print(f'[WARN] _build_safe_db_uri parse falhou ({e}). usando string original')
    return url


class Config:
    SECRET_KEY = os.getenv('SECRET_KEY', 'dev-secret-key-change-me-in-production')
    raw_database_url = os.getenv('DATABASE_URL')
    SQLALCHEMY_DATABASE_URI = _build_safe_db_uri(raw_database_url)
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    OPENAI_API_KEY = os.getenv('OPENAI_API_KEY', '')
    MERCADOPAGO_PUBLIC_KEY = os.getenv('MERCADOPAGO_PUBLIC_KEY', '')
    MERCADOPAGO_ACCESS_TOKEN = os.getenv('MERCADOPAGO_ACCESS_TOKEN', '')
    MERCADOPAGO_WEBHOOK_SECRET = os.getenv('MERCADOPAGO_WEBHOOK_SECRET', 'amp-webhook-secret')
