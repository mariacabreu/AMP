import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dotenv import load_dotenv
load_dotenv()
from app import create_app, db
from app.models.models import User, Subscription
from app.routes.payment_routes import _activate_user_premium, _calculate_expires_at
from datetime import datetime

app = create_app()
with app.app_context():
    user = User.query.get(1)
    if not user:
        print("ERRO: usuário demo ID=1 não existe")
        sys.exit(1)

    print(f"Usuário demo: id={user.id}, email={user.email}")
    print(f"Antes: is_premium={user.is_premium}, plan_type={user.plan_type}, expires_at={user.premium_expires_at}")

    subs = Subscription.query.filter_by(user_id=user.id).order_by(Subscription.id.desc()).first()
    plano = subs.plan_type if subs else 'mensal'
    print(f"Plano a ativar: {plano} (subscription_id={subs.id if subs else 'n/a'})")

    expires = _calculate_expires_at(plano)
    _activate_user_premium(user, plano, expires_at=expires)

    if subs:
        subs.status = 'authorized'
        subs.updated_at = datetime.utcnow().isoformat(timespec='seconds')

    try:
        db.session.commit()
        print("\n=== SUCESSO! Usuário Premium ativado ===")
        print(f"  is_premium        = {user.is_premium}")
        print(f"  plan_type         = {user.plan_type}")
        print(f"  premium_expires_at= {user.premium_expires_at}")
        if subs:
            print(f"  Subscription {subs.id} status = {subs.status}")
    except Exception as e:
        db.session.rollback()
        print(f"ERRO commit: {e}")
        sys.exit(2)
