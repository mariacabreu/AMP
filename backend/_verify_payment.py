import sys
sys.path.insert(0, '.')
log = []
try:
    from app import create_app
    from app.routes.payment_routes import payment_bp
    from app.models.models import Subscription, User
    from app.config.config import Config
    log.append("1. IMPORTS BACKEND OK")
    log.append("   - Subscription model criado")
    log.append("   - User.premium_expires_at: " + str(hasattr(User, 'premium_expires_at')))
    log.append("   - payment_bp: registrado")

    app = create_app()
    rules = [r.rule for r in app.url_map.iter_rules() if 'payment' in r.rule.lower()]
    log.append("\n2. ROTAS DE PAGAMENTO:")
    for r in sorted(rules):
        log.append("   - " + r)
    log.append("\n3. PLAN_PRICES_BRL:")
    from app.routes.payment_routes import PLAN_PRICES
    log.append(str(PLAN_PRICES))
    log.append("\nSTATUS: SUCESSO")
except Exception as e:
    log.append("ERRO: " + type(e).__name__ + ": " + str(e))
    import traceback
    log.append(traceback.format_exc())

with open('_verify_output.txt', 'w') as f:
    f.write('\n'.join(log))
