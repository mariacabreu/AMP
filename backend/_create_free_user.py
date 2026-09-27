import os
from app import create_app, db
from app.config.config import Config, _build_safe_db_uri
from app.models.models import User

EMAIL = "teste@free.com"
SENHA = "123456"
NOME = "Usuário Teste Free"

_safe_uri = None
if Config.SQLALCHEMY_DATABASE_URI:
    _safe_uri = Config.SQLALCHEMY_DATABASE_URI
elif os.getenv('DATABASE_URL'):
    _safe_uri = _build_safe_db_uri(os.getenv('DATABASE_URL'))

if not _safe_uri:
    basedir = os.path.abspath(os.path.dirname(__file__))
    _safe_uri = 'sqlite:///' + os.path.join(basedir, 'amp_db.db')

class CustomConfig(Config):
    SQLALCHEMY_DATABASE_URI = _safe_uri

app = create_app(config_class=CustomConfig)
with app.app_context():
    existente = User.query.filter_by(email=EMAIL).first()
    if existente:
        print(f"Usuário já existe: {EMAIL}")
        print(f"Nome: {existente.full_name}")
        print(f"Plano: {existente.plan_type}")
        print(f"Premium: {existente.is_premium}")
    else:
        novo = User(
            full_name=NOME,
            email=EMAIL,
            password=SENHA,
        )
        db.session.add(novo)
        db.session.commit()
        print(f"Usuário FREE criado com sucesso!")
        print(f"Email: {EMAIL}")
        print(f"Senha: {SENHA}")
        print(f"Nome: {NOME}")
        print(f"Plano: free")
