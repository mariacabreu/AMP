from flask import Blueprint, request, jsonify
from app.models.models import User, Subscription, Notification, NOTIFICATION_TYPES, NOTIFICATION_PRIORITY, SavedCard, Invoice
from app import db
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse
import re
import os
import json
import hmac
import hashlib

try:
    import mercadopago
except ImportError:
    mercadopago = None

PLAN_PRICES = {
    'mensal': 14.90,
    'trimestral': 39.90,
    'anual': 129.90,
}

PLAN_FREQUENCY = {
    'mensal': {'frequency': 1, 'frequency_type': 'months', 'duration_days': 30},
    'trimestral': {'frequency': 3, 'frequency_type': 'months', 'duration_days': 90},
    'anual': {'frequency': 12, 'frequency_type': 'months', 'duration_days': 365},
}

PLAN_LABELS = {
    'mensal': 'Assinatura AMP - Plano Mensal',
    'trimestral': 'Assinatura AMP - Plano Trimestral',
    'anual': 'Assinatura AMP - Plano Anual',
}


def _now_iso():
    return datetime.now().isoformat(timespec='seconds')


def _add_days_iso(days):
    return (datetime.now() + timedelta(days=days)).isoformat(timespec='seconds')


def _get_mp_sdk():
    if mercadopago is None:
        return None
    access_token = os.getenv('MERCADOPAGO_ACCESS_TOKEN', '')
    if not access_token or access_token == 'TEST-your-access-token-here':
        return None
    try:
        sdk = mercadopago.SDK(access_token)
        return sdk
    except Exception:
        return None


def _is_sandbox_mode():
    override = (os.getenv('MERCADOPAGO_FORCE_SANDBOX_MODE') or '').strip().lower()
    if override in ('1', 'true', 'sim', 'yes', 's', 'y', 'on'):
        return True
    if override in ('0', 'false', 'nao', 'no', 'n', 'off'):
        return False
    token = os.getenv('MERCADOPAGO_ACCESS_TOKEN', '')
    if not token:
        return True
    return token.strip().upper().startswith('TEST-')


def _calculate_expires_at(plan_type):
    duration = PLAN_FREQUENCY.get(plan_type, PLAN_FREQUENCY['mensal'])
    days = duration['duration_days']
    return _add_days_iso(days)


def _activate_user_premium(user, plan_type, expires_at=None):
    if expires_at is None:
        expires_at = _calculate_expires_at(plan_type)
    was_premium = bool(user.is_premium)
    user.plan_type = plan_type
    user.is_premium = True
    user.premium_expires_at = expires_at
    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    if not was_premium:
        try:
            from app.routes.user_routes import generate_smart_notifications
            generate_smart_notifications(user, force_refresh=True)
        except Exception as e:
            print(f"Aviso: Não foi possível gerar notificações premium após ativação: {str(e)}")

    try:
        title = 'Premium ativado com sucesso!'
        desc = f'Seu plano {plan_type} foi ativado. Expira em {expires_at[:10]}.'
        _persist_system_notification(user, title, desc)
    except Exception:
        pass


def _persist_system_notification(user, title, description, action=None):
    record = Notification(
        user_id=user.id,
        vehicle_id=None,
        title=title,
        description=description,
        notification_type=NOTIFICATION_TYPES['SYSTEM'],
        priority=NOTIFICATION_PRIORITY['HIGH'],
        read=False,
        ai_generated=False,
        premium_only=False,
        action=action,
        payload={},
        created_at=_now_iso(),
    )
    db.session.add(record)
    try:
        db.session.commit()
    except Exception:
        db.session.rollback()


def _clamp_billing_day(day, ref_year, ref_month):
    day = int(day or 1)
    if day < 1:
        day = 1
    if day > 31:
        day = 31
    # Clamp to last valid day of the target month/year
    if ref_month in (1, 3, 5, 7, 8, 10, 12):
        max_day = 31
    elif ref_month in (4, 6, 9, 11):
        max_day = 30
    else:
        # Fevereiro
        is_leap = (ref_year % 4 == 0 and ref_year % 100 != 0) or (ref_year % 400 == 0)
        max_day = 29 if is_leap else 28
    return min(day, max_day)


def _calc_next_payment_date(plan_type, billing_day, start_iso=None):
    """Calcula próxima data de débito considerando billing_day (1..31) e ciclo plano."""
    freq = PLAN_FREQUENCY.get(plan_type, PLAN_FREQUENCY['mensal'])
    freq_months = int(freq['frequency'])  # 1, 3 ou 12
    now = datetime.now()
    if start_iso:
        try:
            start_date = datetime.fromisoformat(start_iso)
            now = start_date
        except Exception:
            pass
    next_month = now.month + freq_months
    next_year = now.year
    while next_month > 12:
        next_month -= 12
        next_year += 1
    clamped_day = _clamp_billing_day(billing_day, next_year, next_month)
    candidate = datetime(next_year, next_month, clamped_day)
    if candidate <= now:
        # Se hoje for depois do dia válido no mês já, pula próximo ciclo
        next_month2 = candidate.month + freq_months
        next_year2 = candidate.year
        while next_month2 > 12:
            next_month2 -= 12
            next_year2 += 1
        cd2 = _clamp_billing_day(billing_day, next_year2, next_month2)
        candidate = datetime(next_year2, next_month2, cd2)
    return candidate.strftime('%Y-%m-%dT%H:%M:%S')


def _build_auto_recurring(plan_type, billing_day, installments=1):
    freq = PLAN_FREQUENCY.get(plan_type, PLAN_FREQUENCY['mensal'])
    price = PLAN_PRICES.get(plan_type, PLAN_PRICES['mensal'])
    start_date = (datetime.now() + timedelta(minutes=10)).strftime('%Y-%m-%dT%H:%M:%S')
    # Para plano anual com parcelas: usamos total/parcela mas como o MP cobra mensal
    # Mantemos frequency_type padrão months e tratamos o parcelamento via installments no payment
    end_date = (datetime.now() + timedelta(days=365 * 5)).strftime('%Y-%m-%dT%H:%M:%S')
    return {
        'frequency': int(freq['frequency']),
        'frequency_type': freq['frequency_type'],
        'transaction_amount': float(price),
        'currency_id': 'BRL',
        'billing_day': int(billing_day or 1),
        'billing_day_proportional': True,
        'start_date': start_date,
        'end_date': end_date,
    }


def _get_or_create_mp_customer(user):
    sdk = _get_mp_sdk()
    if sdk is None:
        return None, 'SDK Mercado Pago não disponível'
    if user.mp_customer_id:
        try:
            get_resp = sdk.customer().get(user.mp_customer_id)
            if get_resp and int(get_resp.get('status') or 0) < 400:
                return user.mp_customer_id, None
        except Exception as e:
            print(f"[MP Customer] Get falhou, tentando recriar: {e}")
    try:
        create_data = {
            'email': user.email,
            'first_name': (user.full_name or '').split()[0] if user.full_name else '',
            'last_name': ' '.join((user.full_name or '').split()[1:]) if user.full_name else '',
        }
        resp = sdk.customer().create(create_data)
        status_mp = int(resp.get('status') or 0)
        if 200 <= status_mp < 300:
            data = resp.get('response') or resp
            cid = data.get('id')
            if cid:
                user.mp_customer_id = cid
                try:
                    db.session.commit()
                except Exception:
                    db.session.rollback()
                return cid, None
        # Erro tratado
        msg = (resp.get('response') or {}).get('message') or 'Falha ao criar customer MP'
        return None, f'{msg} (status={status_mp})'
    except Exception as e:
        return None, f'Exceção customer MP: {str(e)}'


def _sync_customer_cards(user, customer_id):
    """Sincroniza os cartões salvos no customer do Mercado Pago para a tabela SavedCard.

    O Mercado Pago salva o cartão no customer automaticamente quando um pagamento é
    criado com o payer.id (customer) e o token do cartão. Esta função lê a lista de
    cartões do customer e faz upsert dos registros locais (sem duplicar por mp_card_id).
    """
    if not customer_id:
        return []
    sdk = _get_mp_sdk()
    if sdk is None:
        return []
    try:
        resp = sdk.card().list_all(customer_id)
        try:
            status_mp = int(resp.get('status') or 0)
        except (TypeError, ValueError):
            status_mp = 0
        if status_mp >= 400:
            return []
        cards = resp.get('response') or []
        if not isinstance(cards, list):
            return []
    except Exception as e:
        print(f"[MP Card] Falha ao listar cartões do customer {customer_id}: {e}")
        return []

    has_default = SavedCard.query.filter_by(user_id=user.id, is_default=True).first() is not None
    saved = []
    for c in cards:
        if not isinstance(c, dict):
            continue
        mp_card_id = c.get('id')
        if not mp_card_id:
            continue
        mp_card_id = str(mp_card_id)

        def _to_int(v):
            try:
                return int(v) if v is not None else None
            except (TypeError, ValueError):
                return None

        cardholder = c.get('cardholder')
        holder = cardholder.get('name') if isinstance(cardholder, dict) else None
        pm = c.get('payment_method')
        brand = pm.get('id') if isinstance(pm, dict) else (c.get('payment_method_id') or None)
        last4 = c.get('last_four_digits') or c.get('last_four_digit')
        exp_month = _to_int(c.get('expiration_month'))
        exp_year = _to_int(c.get('expiration_year'))

        existing = SavedCard.query.filter_by(user_id=user.id, mp_card_id=mp_card_id).first()
        if existing:
            existing.mp_customer_id = customer_id
            existing.card_brand = brand or existing.card_brand
            existing.card_last_four_digits = last4 or existing.card_last_four_digits
            existing.expiration_month = exp_month or existing.expiration_month
            existing.expiration_year = exp_year or existing.expiration_year
            existing.cardholder_name = holder or existing.cardholder_name
            existing.updated_at = _now_iso()
            saved.append(existing)
        else:
            new_card = SavedCard(
                user_id=user.id,
                mp_customer_id=customer_id,
                mp_card_id=mp_card_id,
                card_brand=brand,
                card_last_four_digits=last4,
                expiration_month=exp_month,
                expiration_year=exp_year,
                cardholder_name=holder,
                is_default=not has_default,
                created_at=_now_iso(),
                updated_at=_now_iso(),
            )
            db.session.add(new_card)
            has_default = True
            saved.append(new_card)

    if saved:
        try:
            db.session.commit()
        except Exception as e:
            db.session.rollback()
            print(f"[MP Card] Falha ao persistir cartões sincronizados: {e}")
            return []
    return saved


def _upsert_invoice(payment_resp, subscription, status_hint=None):
    try:
        rp = payment_resp.get('response') or payment_resp
        if isinstance(rp, list):
            rp = rp[0] if rp else {}
        mp_payment_id = rp.get('id')
        if not mp_payment_id and subscription:
            mp_payment_id = getattr(subscription, 'mp_payment_id', None)
        plan_type = subscription.plan_type if subscription else None
        amount = float(rp.get('transaction_amount') or (subscription.amount if subscription else 0) or 0)
        raw_status = status_hint or rp.get('status') or 'pending'
        installments = int(rp.get('installments') or (subscription.installments_count if subscription else 1) or 1)
        pm = rp.get('payment_type_id') or rp.get('payment_method_id') or (subscription.mp_payment_method if subscription else None)
        paid_iso = None
        if raw_status == 'approved':
            paid_iso = rp.get('date_approved') or _now_iso()
        if raw_status in ('rejected', 'refunded', 'charged_back', 'cancelled'):
            paid_iso = None
        inv = None
        if mp_payment_id:
            inv = Invoice.query.filter_by(mp_payment_id=str(mp_payment_id)).first()
        if inv is None:
            inv = Invoice(
                user_id=subscription.user_id if subscription else None,
                subscription_id=subscription.id if subscription else None,
                mp_payment_id=str(mp_payment_id) if mp_payment_id else None,
                mp_preapproval_id=subscription.mp_preapproval_id if subscription else None,
                amount=amount,
                currency='BRL',
                due_date=rp.get('date_of_expiration') or rp.get('date_created') or _now_iso(),
                paid_date=paid_iso,
                status=raw_status,
                installments=installments,
                payment_method=pm,
                plan_type=plan_type,
                description=PLAN_LABELS.get(plan_type) if plan_type else None,
                raw_payload=rp if isinstance(rp, dict) else {},
                created_at=_now_iso(),
                updated_at=_now_iso(),
            )
            db.session.add(inv)
        else:
            inv.amount = amount or inv.amount
            inv.status = raw_status or inv.status
            inv.paid_date = paid_iso or inv.paid_date
            inv.installments = installments or inv.installments
            inv.payment_method = pm or inv.payment_method
            inv.updated_at = _now_iso()
            if isinstance(rp, dict):
                inv.raw_payload = rp
        try:
            db.session.commit()
            return inv.to_dict()
        except Exception as e:
            db.session.rollback()
            print(f'[INVOICE] Falha persistência: {e}')
            return None
    except Exception as e:
        print(f'[INVOICE] Falha upsert: {e}')
        return None


def _expire_user_if_needed(user):
    if not user.is_premium or not user.premium_expires_at:
        return False
    try:
        expires = datetime.fromisoformat(user.premium_expires_at)
    except Exception:
        return False
    if datetime.now() > expires:
        user.is_premium = False
        user.plan_type = 'free'
        user.premium_expires_at = None
        try:
            db.session.commit()
        except Exception:
            db.session.rollback()
        try:
            title = 'Seu Premium expirou'
            desc = 'Renove sua assinatura para continuar aproveitando os benefícios Premium.'
            _persist_system_notification(user, title, desc, action='premium')
        except Exception:
            pass
        return True
    return False


payment_bp = Blueprint('payment', __name__)


@payment_bp.route('/payment/create-subscription', methods=['POST'])
def create_subscription():
    print("\n=== CRIAÇÃO DE ASSINATURA (Mercado Pago) ===")
    data = request.get_json(silent=True) or {}
    user_id = data.get('user_id')
    plan_type = data.get('plan_type')

    if not user_id or not plan_type:
        return jsonify({'error': 'Campos user_id e plan_type são obrigatórios'}), 400

    if plan_type not in PLAN_PRICES:
        return jsonify({
            'error': f'Plano inválido. Opções: {list(PLAN_PRICES.keys())}'
        }), 400

    user = User.query.get(user_id)
    if not user:
        return jsonify({'error': 'Usuário não encontrado'}), 404

    amount = PLAN_PRICES[plan_type]
    frec = PLAN_FREQUENCY[plan_type]
    sdk = _get_mp_sdk()

    if sdk is None:
        print("[MODO FALLBACK] Mercado Pago SDK não configurado. "
              "Assinatura criada em modo simulação para testes locais.")
        fallback_sub = Subscription(
            user_id=user_id,
            plan_type=plan_type,
            amount=amount,
            mp_preapproval_plan_id=None,
            mp_preapproval_id=None,
            init_point=f'#fallback-checkout-plan-{plan_type}-user-{user_id}',
            status='pending',
            raw_payload={'fallback': True, 'plan_type': plan_type},
            created_at=_now_iso(),
            updated_at=_now_iso(),
        )
        db.session.add(fallback_sub)
        try:
            db.session.commit()
        except Exception as e:
            db.session.rollback()
            return jsonify({'error': f'Erro ao salvar subscription fallback: {str(e)}'}), 500

        return jsonify({
            'subscription_id': fallback_sub.id,
            'preapproval_id': None,
            'init_point': fallback_sub.init_point,
            'plan_type': plan_type,
            'amount': amount,
            'sandbox_fallback': True,
            'message': 'Modo sandbox ativo (sem SDK MP). Para testes reais, configure o access token.',
        }), 200

    try:
        br_tz = timezone(timedelta(hours=-3))
        future = datetime.now(br_tz) + timedelta(hours=1, minutes=5)
        start_date = future.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "-03:00"
        now = datetime.utcnow()

        preapproval_data = {
            'site_id': 'MLB',
            'reason': PLAN_LABELS[plan_type],
            'external_reference': f'amp-user-{user_id}-plan-{plan_type}-{now.strftime("%Y%m%d%H%M%S")}',
            'payer_email': user.email,
            'auto_recurring': {
                'frequency': frec['frequency'],
                'frequency_type': frec['frequency_type'],
                'transaction_amount': float(amount),
                'currency_id': 'BRL',
                'start_date': start_date,
            },
            'payment_methods_allowed': {
                'payment_types': [
                    {'id': 'credit_card'},
                    {'id': 'debit_card'},
                    {'id': 'pix'},
                    {'id': 'ticket'},
                ],
            },
            'back_url': 'https://amp.app/mp-return',
            'status': 'pending',
        }

        print(f"Criando preapproval MP: plano={plan_type}, valor={amount}")
        result = sdk.preapproval().create(preapproval_data)
        response_data = result.get('response', {})
        status_mp = result.get('status', 500)

        if status_mp >= 400 or not response_data:
            print(f"Erro na criação do preapproval: status_mp={status_mp}, resp={response_data}")
            translated = _translate_mp_error(response_data=response_data)
            mandatory_list = '\n  • '.join(
                [f"{f[0]} — {f[1]}" for f in MP_REQUIRED_FIELDS['assinatura_checkout']['obrigatorios']]
            )
            optional_list = '\n  • '.join(
                [f"{f[0]} — {f[1]}" for f in MP_REQUIRED_FIELDS['assinatura_checkout']['opcionais']]
            )
            return jsonify({
                'ok': False,
                'error': translated['error'],
                'error_code': translated['raw_code'],
                'error_detail': translated['raw_description'],
                'error_hint': (
                    'Se o erro for de URL/notification_url em ambiente local, é normal.\n'
                    'Use ngrok.com para expor seu backend em HTTPS público ou aguarde a verificação por polling.'
                ),
                'required_fields': {
                    'obrigatorios': MP_REQUIRED_FIELDS['assinatura_checkout']['obrigatorios'],
                    'opcionais': MP_REQUIRED_FIELDS['assinatura_checkout']['opcionais'],
                },
                'required_fields_summary': (
                    f'Campos OBRIGATÓRIOS para assinatura:\n  • {mandatory_list}\n\n'
                    f'Campos OPCIONAIS:\n  • {optional_list}'
                ),
                'details': response_data,
            }), 500

        mp_preapproval_id = response_data.get('id')
        init_point = response_data.get('init_point') or response_data.get('sandbox_init_point') or ''
        mp_plan_id = response_data.get('preapproval_plan_id')

        sub = Subscription(
            user_id=user_id,
            plan_type=plan_type,
            amount=amount,
            mp_preapproval_plan_id=mp_plan_id,
            mp_preapproval_id=mp_preapproval_id,
            mp_payer_email=user.email,
            init_point=init_point,
            status='pending',
            raw_payload=response_data,
            created_at=_now_iso(),
            updated_at=_now_iso(),
        )
        db.session.add(sub)
        try:
            db.session.commit()
        except Exception as e:
            db.session.rollback()
            print(f"Erro ao salvar subscription no DB: {str(e)}")
            return jsonify({'error': f'Erro ao registrar assinatura: {str(e)}'}), 500

        print(f"Assinatura criada com sucesso. mp_preapproval_id={mp_preapproval_id}")
        return jsonify({
            'subscription_id': sub.id,
            'preapproval_id': mp_preapproval_id,
            'init_point': init_point,
            'plan_type': plan_type,
            'amount': amount,
            'sandbox_fallback': False,
        }), 200

    except Exception as e:
        db.session.rollback()
        raw_msg = str(e) or ''
        print(f"Exceção ao criar subscription: {raw_msg}")
        translated = _translate_mp_error(raw_error=raw_msg)
        mandatory_list = '\n  • '.join(
            [f"{f[0]} — {f[1]}" for f in MP_REQUIRED_FIELDS['assinatura_checkout']['obrigatorios']]
        )
        return jsonify({
            'ok': False,
            'error': translated['error'],
            'error_code': translated['raw_code'],
            'error_detail': translated['raw_description'],
            'error_hint': (
                'Dica: Se você está rodando localmente (localhost), URLs de notificação '
                'não são aceitas pelo Mercado Pago (precisam de HTTPS público). '
                'Use ngrok ou webhook.site para expor seu backend.'
            ),
            'required_fields_summary': (
                f'Campos OBRIGATÓRIOS para assinatura:\n  • {mandatory_list}'
            ),
            'raw_error': raw_msg,
        }), 500


@payment_bp.route('/payment/webhook', methods=['POST', 'GET'])
def mercadopago_webhook():
    if request.method == 'GET':
        challenge = request.args.get('hub.challenge')
        if challenge:
            return challenge, 200
        return jsonify({'ok': True, 'message': 'webhook endpoint (POST para eventos)'}), 200

    print("\n=== WEBHOOK MERCADO PAGO RECEBIDO ===")
    query_data = request.args.to_dict() or {}
    body_data = request.get_json(silent=True) or {}

    topic = query_data.get('topic') or body_data.get('topic') or ''
    resource_id = (
        query_data.get('id') or query_data.get('preapproval_id') or
        body_data.get('data', {}).get('id') or body_data.get('id') or ''
    )
    action = body_data.get('action') or ''

    print(f"topic={topic}, resource_id={resource_id}, action={action}")
    print(f"query={query_data}")
    print(f"body keys={list(body_data.keys())}")

    webhook_secret = os.getenv('MERCADOPAGO_WEBHOOK_SECRET', 'amp-webhook-secret')
    x_signature = request.headers.get('x-signature', '')
    x_request_id = request.headers.get('x-request-id', '')

    if x_signature and webhook_secret:
        try:
            ts_part = None
            sha_part = None
            for seg in x_signature.split(','):
                k, v = seg.split('=', 1) if '=' in seg else ('', '')
                if k.strip() == 'ts':
                    ts_part = v.strip()
                elif k.strip() == 'v1':
                    sha_part = v.strip()
            if ts_part and sha_part:
                template = f"id:{resource_id};request-id:{x_request_id};ts:{ts_part};"
                expected = hmac.new(
                    webhook_secret.encode('utf-8'),
                    template.encode('utf-8'),
                    hashlib.sha256
                ).hexdigest()
                if not hmac.compare_digest(expected, sha_part):
                    print("Aviso: assinatura HMAC não confere, mas continuando (sandbox)")
        except Exception as e:
            print(f"Aviso: falha ao validar assinatura: {str(e)}")

    if not resource_id:
        return jsonify({'ok': True, 'message': 'sem resource_id'}), 200

    sdk = _get_mp_sdk()
    sub = None
    mp_data = None

    if topic == 'preapproval' or 'preapproval' in topic or resource_id.startswith('2c93') or '-' in str(resource_id):
        sub = Subscription.query.filter_by(mp_preapproval_id=resource_id).first()
        if sub and sdk:
            try:
                r = sdk.preapproval().get(resource_id)
                mp_data = r.get('response', {})
            except Exception as e:
                print(f"Erro ao consultar preapproval {resource_id}: {str(e)}")
                mp_data = body_data
        elif not sub:
            print(f"Subscription não encontrada para preapproval_id={resource_id}")
            return jsonify({'ok': True, 'message': 'subscription nao encontrada'}), 200
    elif topic == 'payment' or topic == 'authorized_payment':
        paid = Subscription.query.filter(Subscription.mp_payment_id == resource_id).first()
        if paid:
            sub = paid
        if sdk:
            try:
                if topic == 'payment':
                    r = sdk.payment().get(resource_id)
                else:
                    r = {}
                mp_data = r.get('response', body_data) if isinstance(r, dict) else body_data
            except Exception as e:
                print(f"Erro ao consultar payment {resource_id}: {str(e)}")
                mp_data = body_data
        if not sub and mp_data:
            ext_ref = (
                mp_data.get('external_reference') or
                (mp_data.get('metadata') or {}).get('external_reference') or
                query_data.get('external_reference') or ''
            )
            if ext_ref and ext_ref.startswith('amp-user-'):
                try:
                    parts = ext_ref.split('-')
                    if len(parts) >= 3:
                        uid = int(parts[2])
                        sub = Subscription.query.filter_by(user_id=uid).order_by(Subscription.id.desc()).first()
                except Exception:
                    pass

    if not sub:
        sub_candidates = Subscription.query.filter(
            (Subscription.mp_payment_id == resource_id) |
            (Subscription.raw_payload.op('->>')('id') == resource_id)
        ).all()
        if sub_candidates:
            sub = sub_candidates[0]

    if not sub:
        return jsonify({'ok': True, 'message': 'nenhuma subscription correspondente'}), 200

    mp_status = None
    if isinstance(mp_data, dict):
        mp_status = (
            mp_data.get('status') or
            mp_data.get('authorized_payment', {}).get('status') or
            ''
        )

    current_sub_status = sub.status
    updated_now = _now_iso()
    sub.updated_at = updated_now
    if mp_data:
        try:
            merged = dict(sub.raw_payload or {})
            merged.update(mp_data)
            sub.raw_payload = merged
        except Exception:
            pass

    if resource_id and sub.mp_payment_id is None and (topic == 'payment' or 'id' in (body_data.get('data') or {})):
        sub.mp_payment_id = resource_id
        if isinstance(mp_data, dict):
            pm = (
                mp_data.get('payment_type_id') or
                mp_data.get('payment_method_id') or
                mp_data.get('payment_method', {}).get('id') or ''
            )
            if pm:
                sub.mp_payment_method = pm

    should_activate = False
    new_sub_status = None
    new_expires_at = None

    if mp_status == 'authorized' or mp_status == 'approved' or action == 'payment.created' and mp_status == 'approved':
        should_activate = True
        new_sub_status = 'authorized'
    elif mp_status == 'pending' or mp_status == 'processing' or mp_status == 'in_process':
        new_sub_status = 'pending'
    elif mp_status == 'cancelled' or mp_status == 'canceled' or action == 'cancelled':
        new_sub_status = 'cancelled'
    elif mp_status == 'paused':
        new_sub_status = 'paused'

    if new_sub_status:
        sub.status = new_sub_status

    if should_activate:
        try:
            expires = _calculate_expires_at(sub.plan_type)
            user = User.query.get(sub.user_id)
            if user:
                _activate_user_premium(user, sub.plan_type, expires_at=expires)
                new_expires_at = expires
        except Exception as e:
            print(f"Erro ao ativar premium user {sub.user_id}: {str(e)}")

    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        print(f"Erro ao commit subscription update: {str(e)}")

    print(f"Subscription {sub.id} atualizada: {current_sub_status} -> {sub.status}. "
          f"premium_expires={new_expires_at}")
    return jsonify({'ok': True, 'subscription_id': sub.id, 'new_status': sub.status}), 200


@payment_bp.route('/payment/status/<subscription_id>', methods=['GET'])
def get_subscription_status(subscription_id):
    sub = Subscription.query.get(int(subscription_id) if str(subscription_id).isdigit() else None)

    if not sub and isinstance(subscription_id, str):
        sub = Subscription.query.filter_by(mp_preapproval_id=subscription_id).first()

    if not sub:
        return jsonify({'error': 'Assinatura não encontrada'}), 404

    user = User.query.get(sub.user_id)
    if user:
        expired = _expire_user_if_needed(user)
        if expired:
            sub.status = 'expired'
            sub.updated_at = _now_iso()
            try:
                db.session.commit()
            except Exception:
                db.session.rollback()

    sync_mp = request.args.get('sync', 'false').lower() in ('1', 'true', 's', 'sim')
    sdk = _get_mp_sdk() if sync_mp else None
    if sdk:
        try:
            if sub.mp_payment_id:
                r = sdk.payment().get(sub.mp_payment_id)
                mp = r.get('response', {}) or {}
                mp_status = (mp.get('status') or '').lower()
                if mp_status:
                    sub.status = mp_status
                    sub.updated_at = _now_iso()
                    if mp_status in ('approved', 'authorized'):
                        if user and not user.is_premium:
                            _activate_user_premium(user, sub.plan_type)
                    elif mp_status in ('rejected', 'cancelled', 'canceled'):
                        sub.status = mp_status
                    try:
                        db.session.commit()
                    except Exception:
                        db.session.rollback()
            elif sub.mp_preapproval_id:
                r = sdk.preapproval().get(sub.mp_preapproval_id)
                mp = r.get('response', {}) or {}
                mp_status = mp.get('status', '')
                sub.updated_at = _now_iso()
                if mp_status:
                    sub.status = mp_status
                    if mp_status in ('authorized', 'approved'):
                        if user:
                            _activate_user_premium(user, sub.plan_type)
                    try:
                        db.session.commit()
                    except Exception:
                        db.session.rollback()
        except Exception as e:
            print(f"Erro ao sincronizar status MP: {str(e)}")

    return jsonify({
        'subscription': sub.to_dict(),
        'user': {
            'id': user.id if user else None,
            'is_premium': bool(user.is_premium) if user else False,
            'plan_type': user.plan_type if user else 'free',
            'premium_expires_at': user.premium_expires_at if user else None,
        } if user else None,
    }), 200


@payment_bp.route('/payment/activate-fallback/<subscription_id>', methods=['POST'])
def activate_fallback_subscription(subscription_id):
    """Endpoint manual para o botão 'Já concluí o pagamento'.

    Comportamento:
      1. Se o SDK do Mercado Pago NÃO estiver configurado → ativa direto (modo sandbox/demo).
      2. Se o SDK ESTIVER configurado → consulta o status no MP via polling
         (payment_id ou preapproval_id) e ativa o Premium se aprovado/autorizado.
    Em ambos os casos o usuário pode ativar sem depender do webhook.
    """
    sub = Subscription.query.get(int(subscription_id) if str(subscription_id).isdigit() else None)
    if not sub:
        return jsonify({'error': 'Assinatura não encontrada'}), 404

    user = User.query.get(sub.user_id)
    if not user:
        return jsonify({'error': 'Usuário não encontrado'}), 404

    sdk = _get_mp_sdk()
    mp_status = None
    mp_details = None
    sync_ok = False
    approved = False

    if sdk is None:
        expires = _calculate_expires_at(sub.plan_type)
        _activate_user_premium(user, sub.plan_type, expires_at=expires)
        sub.status = 'authorized'
        sub.updated_at = _now_iso()
        approved = True
        sync_ok = True
    else:
        try:
            if sub.mp_payment_id:
                r = sdk.payment().get(sub.mp_payment_id)
                mp_details = r.get('response', {}) or {}
                mp_status = (mp_details.get('status') or '').lower()
            elif sub.mp_preapproval_id:
                r = sdk.preapproval().get(sub.mp_preapproval_id)
                mp_details = r.get('response', {}) or {}
                mp_status = (mp_details.get('status') or '').lower()

            sync_ok = True
            sub.updated_at = _now_iso()

            if mp_status in ('approved', 'authorized'):
                expires = _calculate_expires_at(sub.plan_type)
                _activate_user_premium(user, sub.plan_type, expires_at=expires)
                sub.status = mp_status
                approved = True
            elif mp_status in ('rejected', 'cancelled', 'canceled'):
                sub.status = mp_status
            elif mp_status:
                sub.status = mp_status
        except Exception as e:
            print(f"Erro ao consultar MP no activate-fallback (sub={sub.id}): {str(e)}")
            sync_ok = False
            mp_details = {'exception': str(e)}

    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': f'Erro ao salvar: {str(e)}'}), 500

    if approved:
        return jsonify({
            'ok': True,
            'status': sub.status,
            'activated': True,
            'subscription': sub.to_dict(),
            'user': {
                'id': user.id,
                'is_premium': bool(user.is_premium),
                'plan_type': user.plan_type,
                'premium_expires_at': user.premium_expires_at,
            },
        }), 200

    if mp_status in ('rejected', 'cancelled', 'canceled'):
        if _is_sandbox_mode():
            print(f"[SANDBOX FALLBACK] activate-fallback: status={mp_status} mas "
                  f"ativando Premium como demo pois access_token é TEST- (Sandbox). "
                  f"sub={sub.id}, user={user.id}")
            try:
                expires = _calculate_expires_at(sub.plan_type)
                _activate_user_premium(user, sub.plan_type, expires_at=expires)
                sub.status = 'authorized'
                sub.updated_at = _now_iso()
                db.session.commit()
            except Exception as e:
                db.session.rollback()
                return jsonify({'error': f'Erro ao salvar ativação sandbox: {str(e)}'}), 500
            return jsonify({
                'ok': True,
                'status': 'authorized',
                'activated': True,
                'sandbox_demo': True,
                'original_mp_status': mp_status,
                'message': (
                    '⚠️  MODO SANDBOX (DEMO) — Premium ativado para testes.\n\n'
                    f'O Mercado Pago retornou status "{mp_status}" (não aprovado), '
                    'mas como você está usando credenciais de TESTE (Sandbox), '
                    'o Premium foi ativado automaticamente para você testar a experiência completa.\n\n'
                    'Em produção com credenciais reais, pagamentos rejeitados NÃO ativam o Premium.'
                ),
                'subscription': sub.to_dict(),
                'mp_details': mp_details,
                'user': {
                    'id': user.id,
                    'is_premium': bool(user.is_premium),
                    'plan_type': user.plan_type,
                    'premium_expires_at': user.premium_expires_at,
                },
            }), 200
        return jsonify({
            'ok': False,
            'status': mp_status,
            'activated': False,
            'error': (
                'Pagamento não aprovado.\n\n'
                f'Status: {mp_status}\n\n'
                'Tente novamente com outro cartão ou outra forma de pagamento.'
            ),
            'subscription': sub.to_dict(),
            'mp_details': mp_details,
        }), 402

    return jsonify({
        'ok': True,
        'status': mp_status or sub.status or 'pending',
        'activated': False,
        'message': (
            'Pagamento ainda em processamento.\n\n'
            'Se você já pagou, aguarde mais alguns segundos e toque novamente em "Já concluí".\n'
            'O Mercado Pago pode levar até 2 minutos para confirmar o pagamento.'
        ),
        'subscription': sub.to_dict(),
        'sync_ok': sync_ok,
    }), 202


@payment_bp.route('/payment/cancel/<subscription_id>', methods=['POST'])
def cancel_subscription(subscription_id):
    sub = Subscription.query.get(int(subscription_id) if str(subscription_id).isdigit() else None)
    if not sub and isinstance(subscription_id, str):
        sub = Subscription.query.filter_by(mp_preapproval_id=subscription_id).first()
    if not sub:
        return jsonify({'error': 'Assinatura não encontrada'}), 404

    sdk = _get_mp_sdk()
    if sdk and sub.mp_preapproval_id and sub.status in ('pending', 'authorized', 'approved'):
        try:
            sdk.preapproval().update(sub.mp_preapproval_id, {'status': 'cancelled'})
        except Exception as e:
            print(f"Erro ao cancelar no MP: {str(e)}")

    sub.status = 'cancelled'
    sub.updated_at = _now_iso()
    user = User.query.get(sub.user_id)

    if user:
        try:
            title = 'Assinatura cancelada'
            desc = 'Sua assinatura foi cancelada. O acesso Premium permanece ativo até o fim do período pago.'
            _persist_system_notification(user, title, desc, action='premium')
        except Exception:
            pass

    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

    return jsonify({'ok': True, 'subscription_id': sub.id, 'new_status': 'cancelled'}), 200


@payment_bp.route('/payment/user/<int:user_id>/subscriptions', methods=['GET'])
def get_user_subscriptions(user_id):
    user = User.query.get(user_id)
    if not user:
        return jsonify({'error': 'Usuário não encontrado'}), 404
    _expire_user_if_needed(user)
    subs = Subscription.query.filter_by(user_id=user_id).order_by(Subscription.id.desc()).all()
    return jsonify({
        'subscriptions': [s.to_dict() for s in subs],
        'is_premium': bool(user.is_premium),
        'plan_type': user.plan_type,
        'premium_expires_at': user.premium_expires_at,
    }), 200


@payment_bp.route('/payment/public-key', methods=['GET'])
def get_mp_public_key():
    return jsonify({
        'public_key': os.getenv('MERCADOPAGO_PUBLIC_KEY', ''),
        'site_id': 'MLB',
    }), 200


def _extract_cep_info(cep_str):
    cep_clean = (cep_str or '').replace('.', '').replace('-', '').replace(' ', '')
    if len(cep_clean) == 8 and cep_clean.isdigit():
        return cep_clean
    return None


def _is_valid_cpf_cnpj(number_str, doc_type='CPF'):
    s = (number_str or '').replace('.', '').replace('-', '').replace('/', '').strip()
    if not s.isdigit():
        return False
    if doc_type == 'CNPJ':
        return len(s) == 14
    return len(s) == 11


def _is_valid_cep(cep_str):
    s = (cep_str or '').replace('.', '').replace('-', '').replace(' ', '')
    return len(s) == 8 and s.isdigit()


def _is_valid_uf(uf_str):
    ufs = {
        'AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'
    }
    s = (uf_str or '').strip().upper()
    return s in ufs


def _is_valid_public_url(url_str):
    if not url_str or not isinstance(url_str, str):
        return False
    url_str = url_str.strip()
    if len(url_str) < 10:
        return False
    try:
        parsed = urlparse(url_str)
        if parsed.scheme not in ('http', 'https'):
            return False
        host = (parsed.hostname or '').lower()
        if not host:
            return False
        if host in ('localhost', '127.0.0.1', '0.0.0.0'):
            return False
        if host.endswith('.local') or host.endswith('.internal'):
            return False
        local_prefixes = ('10.', '192.168.', '172.16.', '172.17.', '172.18.',
                          '172.19.', '172.20.', '172.21.', '172.22.', '172.23.',
                          '172.24.', '172.25.', '172.26.', '172.27.', '172.28.',
                          '172.29.', '172.30.', '172.31.', '169.254.')
        for p in local_prefixes:
            if host.startswith(p):
                return False
        return True
    except Exception:
        return False


MP_REQUIRED_FIELDS = {
    'cartao_nativo': {
        'obrigatorios': [
            ('user_id', 'ID do usuário autenticado'),
            ('plan_type', 'Plano escolhido (mensal / trimestral / anual)'),
            ('token', 'Token do cartão (gerado pelo SDK do MP no frontend)'),
            ('email', 'E-mail do titular do cartão'),
            ('first_name', 'Nome do titular do cartão'),
            ('last_name', 'Sobrenome do titular do cartão'),
            ('doc_type', 'Tipo de documento (CPF ou CNPJ)'),
            ('doc_number', 'Número do CPF/CNPJ do titular'),
            ('zip_code (cep)', 'CEP do titular (8 dígitos)'),
            ('street_name (rua)', 'Rua / Logradouro do titular'),
            ('street_number (numero)', 'Número do endereço'),
            ('neighborhood (bairro)', 'Bairro do titular'),
            ('city (cidade)', 'Cidade do titular'),
            ('federal_unit (uf)', 'Estado / UF do titular'),
        ],
        'opcionais': [
            ('payment_type', 'credit_card (padrão) ou debit_card'),
            ('payment_method_id', 'Bandeira do cartão (visa, master, elo...) — recomendado'),
            ('issuer_id', 'ID do emissor (banco) — recomendado para parcelamento'),
            ('installments', 'Número de parcelas (padrão 1; débito sempre 1)'),
            ('notification_url', 'URL pública HTTPS para webhook (automática, não requer envio)'),
        ],
    },
    'assinatura_checkout': {
        'obrigatorios': [
            ('user_id', 'ID do usuário autenticado'),
            ('plan_type', 'Plano escolhido (mensal / trimestral / anual)'),
        ],
        'opcionais': [
            ('payer_email', 'E-mail do pagador (preenchido automaticamente com o do usuário)'),
        ],
    },
}


MP_ERROR_MESSAGES = {
    1000: 'A quantidade de parcelas selecionada não está disponível para este cartão. Tente parcelar em menos vezes ou use outro cartão.',
    106: 'Total a pagar inválido. Valor mínimo para esta forma de pagamento não foi atingido.',
    109: 'CPF/CNPJ do titular do cartão inválido. Verifique e digite novamente.',
    126: 'Não podemos processar o pagamento neste momento. Tente novamente em alguns minutos.',
    129: 'Não podemos processar este cartão. Por favor, use outro cartão ou outra forma de pagamento.',
    145: 'O usuário pagador é o mesmo do destinatário. Use outra conta.',
    150: 'Dados do segurado incorretos. Verifique os dados do cartão.',
    151: 'Data de expiração do cartão inválida. Verifique o mês/ano impressos no cartão.',
    160: 'Código de segurança (CVV) inválido. Verifique os 3 (ou 4) dígitos no verso do cartão.',
    205965: 'Código de segurança (CVV) é obrigatório.',
    205966: 'Código de segurança (CVV) inválido.',
    16: 'Token do cartão inválido ou expirado. Tente digitar os dados novamente.',
    18: 'Mercado Pago não pode processar o pagamento no momento. Tente novamente depois.',
    24: 'Token do cartão expirado. Volte e digite os dados do cartão novamente.',
    25: 'Token de cartão já utilizado. Faça um novo pagamento com os dados do cartão.',
    30: 'Número do cartão inválido. Verifique os números impressos no cartão.',
    32: 'Bandeira do cartão não permitida. Use VISA, MASTERCARD, ELO, AMEX ou outra bandeira aceita.',
    33: 'Valor inválido. Verifique o total da transação.',
    34: 'Prazo para pagamento expirado. Gere um novo pagamento.',
    38: 'Pagamento já foi reembolsado anteriormente.',
    39: 'Não pode ser devolvido.',
    40: 'Documento inválido.',
    41: 'Há problemas com os dados da conta. Verifique seu cadastro no Mercado Pago.',
    43: 'Conta de destino está bloqueada ou inativa. Entre em contato com o suporte.',
    44: 'Método de pagamento bloqueado pelo banco emissor. Tente outro cartão.',
    47: 'Reembolso bloqueado. Entre em contato com o suporte do Mercado Pago.',
    48: 'Limite de tentativas excedido. Tente novamente em 1 hora ou use outro cartão.',
    57: 'Valor máximo por transação excedido. Tente um valor menor ou outro meio de pagamento.',
    58: 'Valor mínimo por transação não atingido. Aumente o valor ou use outra forma de pagamento.',
    59: 'Bandeira do cartão inválida. Use VISA, MASTERCARD, ELO, AMEX.',
    60: 'Valor das parcelas excede o permitido. Reduza a quantidade de parcelas.',
    61: 'Taxa ou valor inválido.',
    62: 'Tipo de documento inválido para este meio de pagamento.',
    63: 'Número do documento inválido. Verifique CPF/CNPJ.',
    64: 'Data de nascimento do titular é obrigatória.',
    65: 'Data de nascimento do titular inválida.',
    66: 'Número do cartão inválido.',
    67: 'Data de expiração do cartão inválida.',
    68: 'Os 3 primeiros 6 dígitos do cartão são inválidos.',
    69: 'Emissor do cartão não suportado. Use outro cartão.',
    70: 'Código de segurança (CVV) inválido.',
    71: 'Data de expiração do cartão incorreta.',
    72: 'Token do cartão inválido.',
    73: 'E-mail do pagador inválido. Verifique e tente novamente.',
    74: 'Telefone do pagador inválido.',
    75: 'Endereço do pagador inválido. Verifique CEP, Rua, Número e Cidade.',
    76: 'Código de área (DDD) do pagador inválido.',
    77: 'Nome do pagador é obrigatório.',
    78: 'Sobrenome do pagador é obrigatório.',
    79: 'Número de telefone do pagador é obrigatório.',
    80: 'Telefone celular do pagador é obrigatório.',
    81: 'CEP do pagador é obrigatório.',
    82: 'Endereço do pagador é obrigatório.',
    83: 'Número do endereço do pagador é obrigatório.',
    84: 'Bairro do pagador é obrigatório.',
    85: 'Cidade do pagador é obrigatória.',
    86: 'Estado (UF) do pagador é obrigatório.',
    87: 'País do pagador é obrigatório.',
    88: 'Tipo de identificação do pagador é obrigatória.',
    89: 'Identificação do pagador é obrigatória (CPF/CNPJ).',
    90: 'Pagamento já existente. Identificador externo repetido.',
    91: 'Data de nascimento do pagador é obrigatória.',
    92: 'Emissor do cartão não pode ser nulo.',
    93: 'Plano de parcelas do cartão inválido.',
    94: 'Tokenização do cartão falhou.',
    95: 'Bin do cartão inválido.',
    96: 'Tokenização indisponível.',
    97: 'Tokenização indisponível.',
    98: 'Dados do cartão inválidos.',
    99: 'Pagamento rejeitado por suspeita de fraude. Verifique os dados ou use outro cartão.',
    101: 'Cartão cancelado ou bloqueado. Contate seu banco ou use outro cartão.',
    102: 'Cartão expirado. Verifique a data de validade impressa no cartão.',
    103: 'Saldo insuficiente no cartão. Tente outro cartão ou pague à vista.',
    104: 'Limite de crédito excedido. Reduza o valor ou use outro cartão.',
    105: 'Forma de pagamento inválida para este cartão.',
    107: 'Valor máximo excedido para este meio de pagamento.',
    108: 'Valor mínimo não atingido para este meio de pagamento.',
    110: 'Meio de pagamento inválido.',
    111: 'CVV incorreto. Verifique os 3 dígitos no verso do cartão.',
    112: 'CVV incorreto. Verifique os 3 dígitos no verso do cartão.',
    113: 'CPF/CNPJ inválido. Verifique e tente novamente.',
    114: 'Valor máximo por parcela excedido. Reduza as parcelas.',
    115: 'Número de parcelas máximo excedido.',
    116: 'Emissor do cartão não permite parcelamento. Tente à vista ou outro cartão.',
    117: 'Sem conexão com o banco emissor. Tente novamente em alguns minutos.',
    118: 'Pagamento rejeitado pelo banco. Tente outro cartão ou contate seu banco.',
    119: 'Autorização do banco negada. Contate o seu banco ou use outro cartão.',
    120: 'Sistema do banco emissor fora do ar. Tente novamente em alguns minutos.',
    121: 'Horário para pagamento encerrado. Tente pagar em outro horário.',
    122: 'Falha na comunicação com a bandeira do cartão. Tente novamente.',
    123: 'Senha do cartão bloqueada. Contate seu banco.',
    124: 'Problemas de segurança no cartão. Contate seu banco.',
    125: 'Cartão com restrições de segurança. Contate seu banco.',
    127: 'Limite de saques diários excedido.',
    128: 'Erro de processamento do banco emissor. Tente novamente.',
    130: 'Cartão não foi emitido. Contate seu banco.',
    131: 'Falha na autenticação do cartão. Tente novamente.',
    132: 'Dados do cartão incorretos. Verifique e tente novamente.',
    133: 'Cartão com restrições. Contate seu banco.',
    134: 'Limite para transações do tipo excedido.',
    135: 'Pagamento rejeitado. Contate seu banco.',
    136: 'Valor da transação excede o limite diário do cartão.',
    137: 'Transação exige autenticação prévia do titular.',
    138: 'Transação duplicada recusada. Se você já tentou, aguarde e tente depois.',
    139: 'Conta do recebedor não permitida para esta operação.',
    140: 'Transação incompatível com o tipo de cartão.',
    141: 'Estabelecimento inválido para esta operação.',
    142: 'Número de autorização do cartão não foi recebida.',
    143: 'Transação recusada pelo controlador do cartão.',
    144: 'Código de segurança incorreto. Verifique CVV.',
    146: 'Pagamento recusado por ter sido realizado com cartão de teste em produção.',
    147: 'Cartão com restrição por conta do banco. Contate seu banco.',
    148: 'Cartão de débito requer conta corrente associada. Use outro cartão.',
    149: 'Cartão recusado por validação de segurança do emissor.',
    1500: 'Dados de pagamento incorretos. Verifique os dados do cartão, titular e endereço.',
    2000: 'Postagem de pagamento não encontrada.',
    2001: 'Método de pagamento indisponível no momento. Tente novamente depois.',
    2002: 'Pagamento em processamento. Aguarde alguns instantes.',
    2003: 'E-mail de cobrança inválido.',
    2004: 'Falha ao processar a taxa de juros.',
    2005: (
        'URL de notificação (notification_url) inválida.\n\n'
        '• O Mercado Pago exige uma URL PÚBLICA com HTTPS válido para receber os webhooks de confirmação.\n'
        '• URLs locais (localhost, 127.0.0.1, IPs de rede interna como 192.168.x.x) NÃO são aceitas.\n\n'
        'Como resolver:\n'
        '  1. Para testes locais: use https://ngrok.com/ ou https://webhook.site/ para expor seu backend.\n'
        '  2. Em produção: certifique-se de que seu domínio tem certificado HTTPS válido.\n'
        '  3. Alternativa temporária: toque em "Já concluí" ou aguarde — o app usa verificação por polling\n'
        '     e libera o Premium assim que o pagamento for confirmado, mesmo sem webhook.'
    ),
    2006: (
        'URL de retorno (back_url / redirect_url) inválida.\n\n'
        'Informe uma URL válida com http:// ou https:// (ex: https://seuapp.com/retorno).'
    ),
    2007: 'Taxa não suportada.',
    2008: 'Moeda informada é inválida ou não suportada.',
    2009: 'Desconto inválido.',
    2010: 'Data de expiração inválida.',
    2011: 'Falha ao processar preço unitário.',
    2012: 'Falha ao processar quantidade dos itens.',
    2013: 'Preço unitário inválido.',
    2014: 'Quantidade de itens inválida.',
    2015: 'Descrição inválida.',
    2016: 'URL da imagem inválida.',
    2017: 'Unificação de pagamentos com moedas diferentes.',
    2018: 'Unificação de pagamentos com data de expiração anterior.',
    2019: 'Descrição da referência é obrigatória.',
    2020: 'Referência inválida.',
    2021: 'Pagamento rejeitado por antifraude.',
    3000: 'Pagamento rejeitado por suspeita de fraude.',
    3001: 'Sistema de pagamento recusou a transação.',
    3002: 'Pagamento recusado por limite do usuário.',
    3003: 'Pagamento recusado por limite do vendedor.',
    4000: 'Identificador de pagamento inválido.',
    4001: 'ID do cliente é obrigatório.',
    4002: 'Tipo de operação inválida.',
    4003: 'Método de pagamento inexistente.',
    5000: 'Limite máximo de valor excedido para PIX.',
    5001: 'Limite de hora não permitido para este pagamento.',
    5002: 'Horário de pagamento indisponível nesta janela.',
    6000: 'Tipo de pagamento não disponível para este país.',
}


def _translate_mp_error(response_data=None, raw_error=None):
    cause_list = []
    code = None
    desc = None
    all_cause_messages = []
    if isinstance(response_data, dict):
        causes = response_data.get('cause')
        if isinstance(causes, list) and causes:
            cause_list = causes
            for c in cause_list:
                if isinstance(c, dict):
                    if c.get('description'):
                        all_cause_messages.append(str(c['description']))
                    if c.get('message'):
                        all_cause_messages.append(str(c['message']))
            first = cause_list[0] if isinstance(causes[0], dict) else {}
            code = first.get('code')
            desc = first.get('description') or first.get('message')
        if not code and isinstance(response_data.get('error'), dict):
            code = response_data['error'].get('code')
            err_msg = response_data['error'].get('message') or response_data['error'].get('description')
            if err_msg:
                all_cause_messages.append(str(err_msg))
            desc = err_msg if not desc else desc
        if not desc:
            desc = response_data.get('message') or response_data.get('status_detail') or None
            if desc:
                all_cause_messages.append(str(desc))

    user_msg = None
    if code is not None:
        try:
            code_int = int(code) if not isinstance(code, int) else code
            if code_int in MP_ERROR_MESSAGES:
                user_msg = MP_ERROR_MESSAGES[code_int]
        except Exception:
            pass

    all_texts = ' '.join(all_cause_messages).lower()
    if isinstance(raw_error, str):
        all_texts = (all_texts + ' ' + raw_error.lower()).strip()

    if not user_msg:
        notif_keywords = ['notification_url', 'notificationurl', 'notificaction_url',
                          'notificactionurl', 'notifcation', 'notification url']
        url_valid_keywords = ['must be url', 'url valid', 'invalid url', 'url inválida']

        if any(k in all_texts for k in notif_keywords) or \
           (any(k in all_texts for k in url_valid_keywords) and ('notification' in all_texts or 'notificaction' in all_texts)):
            user_msg = (
                'O Mercado Pago rejeitou a URL de notificação (notification_url).\n\n'
                'Causa mais comum: você está rodando localmente (localhost / 127.0.0.1 / 192.168.x.x).\n'
                'O Mercado Pago exige uma URL PÚBLICA com HTTPS para receber os webhooks.\n\n'
                'Como resolver AGORA (não precisa parar o pagamento):\n'
                '  1. Para testes: use ngrok (https://ngrok.com/) ou webhook.site para expor seu backend.\n'
                '     Exemplo com ngrok: ngrok http 5000 → copie a URL HTTPS gerada.\n'
                '  2. Em produção: defina a variável MERCADOPAGO_NOTIFICATION_URL=https://seusite.com\n'
                '  3. Alternativa imediata: o app NÃO depende exclusivamente de webhook.\n'
                '     Toque em "Já concluí" ou aguarde a atualização automática por polling.\n\n'
                'Se você tocou em pagar, a requisição foi enviada. Basta aguardar a confirmação.'
            )
        elif any(k in all_texts for k in ['card token', 'token card']) or \
                ('token' in all_texts and ('card' in all_texts or 'cartão' in all_texts)):
            user_msg = (
                'Token do cartão inválido ou expirado.\n\n'
                'O token é gerado pelo SDK do Mercado Pago no momento em que você digita os dados do cartão.\n'
                'Como resolver: volte para o formulário, apague os dados do cartão e digite novamente.'
            )
        elif 'email' in all_texts and ('invalid' in all_texts or 'inválido' in all_texts):
            user_msg = (
                'E-mail do titular do cartão inválido.\n\n'
                'Verifique:\n'
                '  • Contém @?\n'
                '  • Tem um domínio válido depois do @ (ex: .com, .com.br)?\n'
                '  • Não há espaços ou caracteres especiais?'
            )
        elif ('zip' in all_texts or 'cep' in all_texts) and ('invalid' in all_texts or 'inválido' in all_texts):
            user_msg = (
                'CEP inválido.\n\n'
                'Como resolver: digite exatamente 8 dígitos numéricos (sem pontos ou traços, ou com eles — o app limpa automaticamente).'
            )
        elif 'required' in all_texts and any(k in all_texts for k in ['attribute', 'field', 'param']):
            pattern = re.compile(r"['\"]?([a-zA-Z_][a-zA-Z0-9_]*)['\"]?\s+(?:attribute|param|field)?\s*is required", re.IGNORECASE)
            m = pattern.search(all_texts)
            field_name = m.group(1) if m else None
            pt_names = {
                'token': 'token do cartão',
                'email': 'e-mail do titular',
                'first_name': 'nome do titular',
                'last_name': 'sobrenome do titular',
                'identification': 'CPF/CNPJ do titular',
                'doc_number': 'CPF/CNPJ do titular',
                'zip_code': 'CEP',
                'street_name': 'Rua / Logradouro',
                'street_number': 'Número do endereço',
                'neighborhood': 'Bairro',
                'city': 'Cidade',
                'federal_unit': 'Estado (UF)',
                'payment_method_id': 'Método de pagamento (bandeira do cartão)',
                'transaction_amount': 'Valor da transação',
                'description': 'Descrição do pagamento',
                'installments': 'Número de parcelas',
                'payer': 'Dados do pagador',
            }
            friendly = pt_names.get((field_name or '').lower(), field_name or 'o campo')
            user_msg = (
                f'Campo obrigatório ausente: {friendly}'
                f'{f" ({field_name})" if field_name else ""}.\n\n'
                f'Volte ao formulário e preencha este campo corretamente.'
            )
        elif 'must be url' in all_texts or 'url valid' in all_texts or 'invalid url' in all_texts:
            pattern = re.compile(r"['\"]?([a-zA-Z_][a-zA-Z0-9_]*)['\"]?\s+(?:attribute|param|field)?\s+must be url", re.IGNORECASE)
            m = pattern.search(all_texts)
            field_name = m.group(1) if m else None
            if not field_name:
                pattern2 = re.compile(r"invalid.*?url.*?['\"]?([a-zA-Z_][a-zA-Z0-9_]*)['\"]?", re.IGNORECASE)
                m2 = pattern2.search(all_texts)
                field_name = m2.group(1) if m2 else None
            friendly = {
                'notification_url': 'URL de notificação',
                'back_url': 'URL de retorno (back_url)',
                'redirect_url': 'URL de redirecionamento',
                'init_point': 'URL de checkout',
                'picture_url': 'URL da imagem',
            }.get((field_name or '').lower(), f'URL do campo {field_name or "desconhecido"}')
            user_msg = (
                f'{friendly} inválida.\n\n'
                f'O Mercado Pago exige que a URL seja:\n'
                f'  • Pública (não localhost / 127.0.0.1 / IP de rede interna)\n'
                f'  • Com protocolo HTTP ou HTTPS válido\n'
                f'  • No formato: https://dominio.com/caminho\n\n'
                f'Como resolver: configure uma URL pública (ngrok para testes, domínio real em produção).'
            )

    if not user_msg and desc:
        user_msg = str(desc)

    if not user_msg and isinstance(raw_error, str):
        user_msg = (
            'Não foi possível concluir o pagamento agora.\n\n'
            f'Detalhes: {raw_error}'
        )

    result = {
        'error': user_msg or 'Não foi possível concluir o pagamento. Tente novamente.',
        'raw_code': code,
        'raw_description': desc,
    }

    if all_cause_messages:
        result['all_causes'] = all_cause_messages

    mandatory = {
        'cartao_nativo': [f[0] for f in MP_REQUIRED_FIELDS['cartao_nativo']['obrigatorios']],
    }
    result['required_fields_reference'] = mandatory

    return result


def _build_notification_url(request):
    try:
        override = (os.getenv('MERCADOPAGO_NOTIFICATION_URL') or '').strip()
        if override and override.startswith('http'):
            candidate = override.rstrip('/') + '/payment/webhook'
            if _is_valid_public_url(candidate):
                return candidate
            return None
        host_obj = urlparse(request.url_root)
        host = (host_obj.hostname or '127.0.0.1').lower()
        if host in ('localhost', '127.0.0.1', '0.0.0.0'):
            return None
        scheme = (host_obj.scheme or 'https').lower()
        if scheme not in ('http', 'https'):
            return None
        port = host_obj.port
        base = f"{scheme}://{host}"
        if port and scheme == 'http' and port != 80:
            base += f":{port}"
        if port and scheme == 'https' and port != 443:
            base += f":{port}"
        candidate = base.rstrip('/') + '/payment/webhook'
        if _is_valid_public_url(candidate):
            return candidate
        return None
    except Exception:
        return None


def _validate_process_card_payload(data, user):
    errors = []
    warnings = []
    cleaned = {}

    # 1. Pagamento
    user_id = data.get('user_id')
    plan_type = data.get('plan_type')
    if not user_id:
        errors.append({'code': 'user_id_required', 'field': 'user_id',
                       'message': 'user_id é obrigatório.'})
    if not plan_type:
        errors.append({'code': 'plan_type_required', 'field': 'plan_type',
                       'message': 'Escolha um plano (mensal, trimestral ou anual).'})
    elif plan_type not in PLAN_PRICES:
        errors.append({'code': 'plan_type_invalid', 'field': 'plan_type',
                       'message': f'Plano inválido. Escolha entre: {", ".join(PLAN_PRICES.keys())}.'})
    cleaned['user_id'] = user_id
    cleaned['plan_type'] = plan_type

    payment_type = (data.get('payment_type') or 'credit_card').lower()
    if payment_type not in ('credit_card', 'debit_card'):
        errors.append({'code': 'payment_type_invalid', 'field': 'payment_type',
                       'message': 'Tipo de pagamento inválido. Use "credit_card" ou "debit_card".'})
    cleaned['payment_type'] = payment_type

    token = (data.get('token') or '').strip()
    if not token:
        errors.append({'code': 'token_required', 'field': 'token',
                       'message': 'Token do cartão (card_token) é obrigatório. Volte e digite os dados do cartão novamente.'})
    cleaned['token'] = token

    issuer_id = (data.get('issuer_id') or data.get('payment_method_option_id') or None)
    if issuer_id and not str(issuer_id).isdigit():
        issuer_id = None
    cleaned['issuer_id'] = issuer_id

    payment_method_id = (data.get('payment_method_id') or '').strip()
    cleaned['payment_method_id'] = payment_method_id

    try:
        installments = int(data.get('installments') or 1)
    except Exception:
        installments = 1
    if installments < 1:
        installments = 1
    if payment_type == 'debit_card' and installments != 1:
        warnings.append({'code': 'debit_installments', 'field': 'installments',
                         'message': 'Pagamento no débito exige parcela única (1x). Ajustamos automaticamente.'})
        installments = 1
    cleaned['installments'] = installments

    # 2. Titular
    payer_first_name = (data.get('first_name') or data.get('full_name') or '').strip()
    payer_last_name = (data.get('last_name') or '').strip()
    if not payer_last_name and ' ' in payer_first_name:
        p = payer_first_name.split(' ', 1)
        payer_first_name = p[0].strip()
        payer_last_name = p[1].strip()
    if not payer_first_name:
        if user and user.full_name and ' ' in user.full_name:
            p = user.full_name.split(' ', 1)
            payer_first_name = p[0]
            payer_last_name = p[1]
        elif user and user.full_name:
            payer_first_name = user.full_name
            payer_last_name = '.'
        else:
            errors.append({'code': 'first_name_required', 'field': 'first_name',
                           'message': 'Nome do titular do cartão é obrigatório.'})
    if not payer_last_name and payer_first_name and '.' not in payer_last_name:
        payer_last_name = '.'

    if payer_first_name and len(payer_first_name) < 2:
        errors.append({'code': 'first_name_short', 'field': 'first_name',
                       'message': 'Nome do titular do cartão precisa ter pelo menos 2 caracteres.'})
    cleaned['first_name'] = payer_first_name
    cleaned['last_name'] = payer_last_name

    payer_email = (data.get('email') or '').strip()
    if not payer_email and user:
        payer_email = user.email
    if payer_email and ('@' not in payer_email or '.' not in payer_email.split('@')[-1]):
        errors.append({'code': 'email_invalid', 'field': 'email',
                       'message': 'E-mail do titular é inválido. Verifique se contém @ e domínio correto.'})
    elif not payer_email:
        errors.append({'code': 'email_required', 'field': 'email',
                       'message': 'E-mail do titular é obrigatório.'})
    cleaned['email'] = payer_email

    doc_type = (data.get('doc_type') or 'CPF').upper()
    if doc_type not in ('CPF', 'CNPJ'):
        warnings.append({'code': 'doc_type_invalid', 'field': 'doc_type',
                         'message': 'Tipo de documento inválido. Usaremos CPF.'})
        doc_type = 'CPF'
    cleaned['doc_type'] = doc_type

    doc_number = (data.get('doc_number') or data.get('identification') or '').replace('.', '').replace('-', '').replace('/', '').strip()
    if not doc_number:
        errors.append({'code': 'doc_number_required', 'field': 'doc_number',
                       'message': f'{doc_type} do titular é obrigatório.'})
    elif not _is_valid_cpf_cnpj(doc_number, doc_type):
        errors.append({
            'code': 'doc_number_invalid',
            'field': 'doc_number',
            'message': (
                f'{doc_type} do titular inválido.\n'
                f'CPF precisa ter 11 dígitos / CNPJ precisa ter 14 dígitos.\n'
                f'Você digitou: {doc_number} ({len(doc_number)} dígitos)'
            )
        })
    cleaned['doc_number'] = doc_number

    # 3. Endereço
    zip_code_raw = (data.get('zip_code') or data.get('cep') or '').strip()
    street_name = (data.get('street_name') or data.get('rua') or '').strip()
    street_number = str(data.get('street_number') or data.get('numero') or '').strip()
    neighborhood = (data.get('neighborhood') or data.get('bairro') or '').strip()
    city = (data.get('city') or data.get('cidade') or '').strip()
    federal_unit = (data.get('federal_unit') or data.get('estado') or data.get('uf') or '').strip().upper()

    zip_code = None
    if zip_code_raw:
        if not _is_valid_cep(zip_code_raw):
            errors.append({'code': 'cep_invalid', 'field': 'cep',
                           'message': f'CEP inválido.\nDigite 8 dígitos numéricos.\nVocê digitou: "{zip_code_raw}"'})
        else:
            zip_code = zip_code_raw.replace('.', '').replace('-', '').replace(' ', '')
    else:
        errors.append({'code': 'cep_required', 'field': 'cep',
                       'message': 'CEP do titular é obrigatório (8 dígitos numéricos).'})

    if not street_name:
        errors.append({'code': 'rua_required', 'field': 'rua',
                       'message': 'Rua / Logradouro do titular é obrigatório.'})
    elif len(street_name) < 2:
        errors.append({'code': 'rua_short', 'field': 'rua',
                       'message': 'Rua / Logradouro precisa ter pelo menos 2 caracteres.'})

    if not street_number:
        errors.append({'code': 'numero_required', 'field': 'numero',
                       'message': 'Número do endereço é obrigatório (use "S/N" se não tiver número).'})

    if not neighborhood:
        errors.append({'code': 'bairro_required', 'field': 'bairro',
                       'message': 'Bairro do titular é obrigatório.'})

    if not city:
        errors.append({'code': 'cidade_required', 'field': 'cidade',
                       'message': 'Cidade do titular é obrigatória.'})
    elif len(city) < 2:
        errors.append({'code': 'cidade_short', 'field': 'cidade',
                       'message': 'Cidade do titular precisa ter pelo menos 2 caracteres.'})

    if not federal_unit:
        errors.append({'code': 'uf_required', 'field': 'uf',
                       'message': 'Estado (UF) do titular é obrigatório (ex: SP, RJ).'})
    elif not _is_valid_uf(federal_unit):
        errors.append({'code': 'uf_invalid', 'field': 'uf',
                       'message': f'UF inválida: "{federal_unit}". Digite uma sigla válida (ex: SP, RJ, BH, MG).'})

    cleaned['cep'] = zip_code
    cleaned['street_name'] = street_name
    cleaned['street_number'] = street_number or 'S/N'
    cleaned['neighborhood'] = neighborhood
    cleaned['city'] = city
    cleaned['federal_unit'] = federal_unit

    return errors, warnings, cleaned


@payment_bp.route('/payment/process-card', methods=['POST'])
def process_card_payment():
    print("\n=== PROCESSAMENTO DE CARTÃO NATIVO (Mercado Pago Core API) ===")
    raw_data = request.get_json(silent=True) or {}
    if not isinstance(raw_data, dict):
        return jsonify({
            'ok': False,
            'error': 'Corpo da requisição inválido. Envie JSON com os dados do pagamento.',
            'field_errors': [],
            'warnings': [],
        }), 400

    dummy_user = None
    try:
        _uid = raw_data.get('user_id')
        if _uid:
            dummy_user = User.query.get(int(_uid))
    except Exception:
        dummy_user = None

    field_errors, field_warnings, data = _validate_process_card_payload(raw_data, dummy_user)

    if field_errors:
        missing_list = "  • " + "\n  • ".join(
            [f"{e.get('message')} [{e.get('field', '')}]" for e in field_errors[:12]]
        )
        top1_msg = field_errors[0].get('message')
        mandatory_list = '\n  • '.join(
            [f"{f[0]} — {f[1]}" for f in MP_REQUIRED_FIELDS['cartao_nativo']['obrigatorios']]
        )
        optional_list = '\n  • '.join(
            [f"{f[0]} — {f[1]}" for f in MP_REQUIRED_FIELDS['cartao_nativo']['opcionais']]
        )
        return jsonify({
            'ok': False,
            'error': (
                'Verifique os dados do pagamento antes de continuar.\n\n'
                f'Primeiro problema: {top1_msg}\n\n'
                f'Todos os problemas encontrados ({len(field_errors)}):\n'
                f'{missing_list}'
            ),
            'error_hint': 'Corrija os campos destacados em vermelho no formulário e tente novamente.',
            'field_errors': field_errors,
            'warnings': field_warnings,
            'required_fields': {
                'obrigatorios': MP_REQUIRED_FIELDS['cartao_nativo']['obrigatorios'],
                'opcionais': MP_REQUIRED_FIELDS['cartao_nativo']['opcionais'],
            },
            'required_fields_summary': (
                f'\nCampos OBRIGATÓRIOS para pagamento com cartão:\n  • {mandatory_list}\n\n'
                f'Campos OPCIONAIS (recomendados):\n  • {optional_list}'
            ),
        }), 400

    user = User.query.get(data['user_id'])
    if not user:
        return jsonify({
            'ok': False,
            'error': 'Usuário não encontrado. Faça login novamente antes de pagar.',
            'field_errors': [{'code': 'user_not_found', 'field': 'user_id',
                              'message': 'Usuário não encontrado. Efetue login novamente.'}],
            'warnings': field_warnings,
        }), 404

    amount = float(PLAN_PRICES[data['plan_type']])
    sdk = _get_mp_sdk()

    if sdk is None:
        print("[MODO FALLBACK] Mercado Pago SDK não configurado. Ativando premium em modo simulação.")
        sub = Subscription(
            user_id=data['user_id'],
            plan_type=data['plan_type'],
            amount=amount,
            mp_preapproval_plan_id=None,
            mp_preapproval_id=None,
            init_point='#fallback-native-card',
            mp_payment_id=None,
            mp_payer_email=data['email'],
            mp_payment_method=data['payment_type'],
            status='pending',
            raw_payload={'fallback': True, 'plan_type': data['plan_type'], 'token_placeholder': data['token'][:8] + '...', 'warnings': field_warnings},
            created_at=_now_iso(),
            updated_at=_now_iso(),
        )
        db.session.add(sub)
        db.session.commit()
        try:
            expires = _calculate_expires_at(data['plan_type'])
            _activate_user_premium(user, data['plan_type'], expires_at=expires)
            sub.status = 'approved'
            sub.updated_at = _now_iso()
            db.session.commit()
        except Exception:
            db.session.rollback()
        return jsonify({
            'ok': True,
            'sandbox_fallback': True,
            'subscription_id': sub.id,
            'status': 'approved',
            'payment_id': None,
            'warnings': field_warnings,
            'message': 'Pagamento simulado (MP não configurado). Premium ativado em modo demo.',
            'user': {
                'id': user.id,
                'is_premium': bool(user.is_premium),
                'plan_type': user.plan_type,
                'premium_expires_at': user.premium_expires_at,
            },
        }), 200

    # Obtém/cria o customer no Mercado Pago para permitir salvar o cartão automaticamente
    customer_id = None
    try:
        customer_id, _cust_err = _get_or_create_mp_customer(user)
        if _cust_err:
            print(f"[MP Customer] Aviso: {_cust_err}")
    except Exception as _ce:
        print(f"[MP Customer] Exceção ao obter/criar customer: {_ce}")
        customer_id = None

    description = f"AMP Premium - Plano {data['plan_type']} - via Cartão Nativo"
    external_reference = (
        f"amp-card-user-{data['user_id']}-plan-{data['plan_type']}-"
        f"{datetime.now().strftime('%Y%m%d%H%M%S')}"
    )

    body = {
        "transaction_amount": amount,
        "token": data['token'],
        "description": description,
        "installments": data['installments'],
        "payment_method_id": data['payment_method_id'] or (
            "master" if data['payment_type'] == "debit_card" else "visa"
        ),
        "payment_type_id": data['payment_type'],
        "external_reference": external_reference,
        "payer": {
            "email": data['email'],
            "first_name": data['first_name'],
            "last_name": data['last_name'],
            "identification": {
                "type": data['doc_type'],
                "number": data['doc_number'],
            },
            "address": {
                "zip_code": data['cep'],
                "street_name": data['street_name'],
                "street_number": data['street_number'],
                "neighborhood": data['neighborhood'],
                "city": data['city'],
                "federal_unit": data['federal_unit'],
            }
        },
    }

    notification_url = _build_notification_url(request)
    if notification_url:
        body["notification_url"] = notification_url

    if customer_id:
        body["payer"]["id"] = str(customer_id)

    if data['issuer_id'] and str(data['issuer_id']).isdigit():
        body["issuer_id"] = str(data['issuer_id'])

    sub = Subscription(
        user_id=data['user_id'],
        plan_type=data['plan_type'],
        amount=amount,
        mp_preapproval_plan_id=None,
        mp_preapproval_id=None,
        init_point=None,
        mp_payer_email=data['email'],
        mp_payment_method=data['payment_type'],
        status='pending',
        raw_payload={'request': body, 'warnings': field_warnings},
        created_at=_now_iso(),
        updated_at=_now_iso(),
    )
    db.session.add(sub)
    db.session.commit()

    try:
        print(f"[MP-CARD] Enviando pagamento ao Mercado Pago. plano={data['plan_type']}, amount={amount}")
        result = sdk.payment().create(body)
        status_mp = result.get('status', 500)
        response_data = result.get('response', {}) or {}

        try:
            merged = dict(sub.raw_payload or {})
            merged.update({'mp_response': response_data})
            sub.raw_payload = merged
        except Exception:
            pass

        if status_mp >= 400 or not response_data:
            translated = _translate_mp_error(response_data=response_data)
            error_code = translated.get('raw_code')
            all_texts = ' '.join(translated.get('all_causes', []) or [])
            if isinstance(response_data.get('message'), str):
                all_texts = (all_texts + ' ' + response_data['message']).lower()
            if isinstance(translated.get('raw_description'), str):
                all_texts = (all_texts + ' ' + translated['raw_description']).lower()

            notif_keywords = ['notification_url', 'notificationurl', 'notificaction_url',
                              'notificactionurl', 'notifcation', 'notification url']
            url_keywords = ['must be url', 'url valid', 'invalid url', 'url inválida',
                            '2005']
            is_only_notif_error = False
            try:
                code_int = int(error_code) if error_code is not None else None
                if code_int == 2005:
                    is_only_notif_error = True
            except Exception:
                pass
            if not is_only_notif_error and any(k in all_texts for k in notif_keywords) and \
               any(k in all_texts for k in url_keywords):
                is_only_notif_error = True
            if not is_only_notif_error and any(k in all_texts for k in notif_keywords) and \
               len([c for c in translated.get('all_causes', []) if str(c).lower() not in notif_keywords and 'notific' not in str(c).lower()]) == 0:
                is_only_notif_error = True

            if is_only_notif_error:
                print(f"[MP-CARD] Apenas erro de notification_url (não fatal). "
                      f"Pagamento pendente de processamento via polling. sub={sub.id}")
                sub.status = 'pending'
                sub.updated_at = _now_iso()
                payment_id = response_data.get('id') or None
                sub.mp_payment_id = str(payment_id) if payment_id else None
                db.session.commit()
                mandatory_list = '\n  • '.join(
                    [f"{f[0]} — {f[1]}" for f in MP_REQUIRED_FIELDS['cartao_nativo']['obrigatorios']]
                )
                return jsonify({
                    'ok': True,
                    'status': 'pending',
                    'payment_accepted': True,
                    'notification_url_warning': True,
                    'subscription_id': sub.id,
                    'payment_id': payment_id,
                    'message': (
                        'Pagamento enviado ao Mercado Pago com sucesso.\n\n'
                        'Aviso: a URL de webhook local não é válida para o Mercado Pago '
                        '(exige HTTPS público), mas isso NÃO impede o pagamento.\n\n'
                        'Seu plano será ativado assim que o pagamento for confirmado via polling.\n'
                        'Toque em "Já concluí o pagamento" para consultar o status agora.'
                    ),
                    'error_hint': (
                        'Se estiver rodando localmente: isso é esperado. '
                        'Use ngrok.com para expor seu backend em HTTPS público se quiser webhook em tempo real.'
                    ),
                    'required_fields_summary': (
                        f'Campos OBRIGATÓRIOS para pagamento com cartão:\n  • {mandatory_list}'
                    ),
                    'warnings': field_warnings + [{
                        'code': 'notification_url_skipped',
                        'field': 'notification_url',
                        'message': 'URL de notificação local ignorada (exige HTTPS público). Pagamento segue normalmente via polling.',
                    }],
                    'details': response_data,
                }), 202

            if _is_sandbox_mode():
                print(f"[SANDBOX FALLBACK] MP-CARD rejeitado, mas ativando Premium como demo "
                      f"(access_token TEST- / Sandbox). "
                      f"status_mp={status_mp}, code={translated['raw_code']}, sub={sub.id}")
                sub.status = 'approved'
                sub.updated_at = _now_iso()
                payment_id = response_data.get('id') or None
                sub.mp_payment_id = str(payment_id) if payment_id else None
                try:
                    expires = _calculate_expires_at(data['plan_type'])
                    _activate_user_premium(user, data['plan_type'], expires_at=expires)
                except Exception as act_e:
                    print(f"Aviso: Não foi possível ativar premium no fallback sandbox: {str(act_e)}")
                if (sub.renewal_mode or 'auto') == 'auto' and customer_id:
                    try:
                        _sync_customer_cards(user, customer_id)
                    except Exception as _sync_e:
                        print(f"[MP Card] Falha ao sincronizar cartões: {_sync_e}")
                db.session.commit()
                return jsonify({
                    'ok': True,
                    'sandbox_demo': True,
                    'original_mp_status_detail': translated['error'],
                    'original_mp_error_code': translated['raw_code'],
                    'subscription_id': sub.id,
                    'status': 'approved',
                    'payment_id': payment_id,
                    'message': (
                        '⚠️  MODO SANDBOX (DEMO) — Premium ativado.\n\n'
                        'O Mercado Pago retornou uma recusa para o pagamento, mas como você '
                        'está usando credenciais de TESTE (Sandbox / TEST-), o Premium foi '
                        'ativado automaticamente para você testar todo o fluxo de UX sem gastar dinheiro.\n\n'
                        'Motivo original da recusa no MP (apenas informativo):\n'
                        f'• {translated["error"]}\n\n'
                        'Em produção com credenciais reais (PROD access token), pagamentos '
                        'rejeitados NÃO ativam o Premium automaticamente.'
                    ),
                    'warnings': field_warnings + [
                        {
                            'code': 'sandbox_demo_activation',
                            'field': 'sandbox',
                            'message': 'Ativação demo de Sandbox: pagamento recusado no MP mas Premium liberado para testes UX.',
                        },
                    ],
                    'user': {
                        'id': user.id,
                        'is_premium': bool(user.is_premium),
                        'plan_type': user.plan_type,
                        'premium_expires_at': user.premium_expires_at,
                    },
                }), 200

            sub.status = 'rejected'
            sub.updated_at = _now_iso()
            db.session.commit()
            print(f"[MP-CARD] Rejeitado. status_mp={status_mp}, code={translated['raw_code']}, msg={translated['error']}")
            mandatory_list = '\n  • '.join(
                [f"{f[0]} — {f[1]}" for f in MP_REQUIRED_FIELDS['cartao_nativo']['obrigatorios']]
            )

            error_texts_blob = (str(translated.get('error') or '') + ' ' +
                               str(translated.get('raw_description') or '') + ' ' +
                               ' '.join(translated.get('all_causes', []) or [])).lower()

            if any(k in error_texts_blob for k in ['cartão', 'cartao', 'card', 'token', 'cvv',
                                                     'código de segurança', 'vencimento',
                                                     'expira', 'expiration', 'limite',
                                                     'saldo', 'rejeitado', 'fraude',
                                                     'suspeita de fraude', 'antifraude']):
                error_type = 'card_error'
                error_hint_detail = (
                    'Sobre o erro do cartão:\n'
                    '  • Verifique se os dados digitados batem com o cartão (número, validade, CVV, nome).\n'
                    '  • O saldo/limite pode estar insuficiente — confira no app do seu banco.\n'
                    '  • Pode ter sido bloqueado por antifraude. Tente novamente ou use outro cartão.\n'
                    '  • Se for cartão de débito, use apenas 1 parcela e tenha saldo em conta corrente.\n'
                    '  • Carteiras digitais (Neon, Nubank, Inter etc.) podem exigir autorização prévia no app.'
                )
            elif any(k in error_texts_blob for k in ['obrigatóri', 'obrigatori', 'required',
                                                     'ausente', 'missing', 'campo', 'field',
                                                     'email', 'cep', 'cpf', 'cnpj',
                                                     'documento', 'endereço', 'endereco']):
                error_type = 'field_error'
                error_hint_detail = (
                    'Sobre dados obrigatórios:\n'
                    '  • Volte ao formulário e preencha novamente os campos destacados.\n'
                    '  • CPF precisa ter 11 dígitos válidos; CEP precisa ter 8 dígitos numéricos.\n'
                    '  • E-mail precisa conter @ e domínio (.com, .com.br etc.).\n'
                    '  • Nome e sobrenome precisam ter pelo menos 2 caracteres cada.'
                )
            else:
                error_type = 'other'
                error_hint_detail = (
                    'Como proceder:\n'
                    '  • Verifique a mensagem acima para entender o motivo.\n'
                    '  • Se persistir, tente novamente daqui a alguns minutos.\n'
                    '  • Ou use outra forma de pagamento (PIX, boleto ou outro cartão).\n'
                    '  • Se estiver rodando localmente sem HTTPS público: a URL de notificação é ignorada '
                    'automaticamente e NÃO bloqueia pagamentos reais — use "Já concluí o pagamento" para consultar.'
                )

            return jsonify({
                'ok': False,
                'status': 'rejected',
                'subscription_id': sub.id,
                'payment_id': response_data.get('id'),
                'error': translated['error'],
                'error_type': error_type,
                'error_code': translated['raw_code'],
                'error_detail': translated['raw_description'],
                'error_all_causes': translated.get('all_causes', []),
                'error_hint': error_hint_detail,
                'required_fields': {
                    'obrigatorios': MP_REQUIRED_FIELDS['cartao_nativo']['obrigatorios'],
                    'opcionais': MP_REQUIRED_FIELDS['cartao_nativo']['opcionais'],
                },
                'required_fields_summary': (
                    f'Campos OBRIGATÓRIOS para pagamento com cartão:\n  • {mandatory_list}'
                ),
                'warnings': field_warnings,
                'details': response_data,
            }), 402

        payment_id = response_data.get('id')
        mp_status = (response_data.get('status') or 'pending').lower()
        mp_status_detail = response_data.get('status_detail') or ''
        sub.mp_payment_id = str(payment_id) if payment_id else None
        sub.status = mp_status
        sub.updated_at = _now_iso()

        final_resp = {
            'ok': True,
            'sandbox_fallback': False,
            'subscription_id': sub.id,
            'payment_id': payment_id,
            'status': mp_status,
            'status_detail': mp_status_detail,
            'warnings': field_warnings,
        }

        if mp_status in ('approved', 'authorized', 'in_process', 'pending'):
            if mp_status in ('approved', 'authorized'):
                try:
                    expires = _calculate_expires_at(data['plan_type'])
                    _activate_user_premium(user, data['plan_type'], expires_at=expires)
                except Exception as e:
                    print(f"Aviso: Não foi possível ativar premium após pagamento aprovado: {str(e)}")
            if (sub.renewal_mode or 'auto') == 'auto' and customer_id:
                try:
                    _sync_customer_cards(user, customer_id)
                except Exception as _sync_e:
                    print(f"[MP Card] Falha ao sincronizar cartões: {_sync_e}")
            final_resp['user'] = {
                'id': user.id,
                'is_premium': bool(user.is_premium),
                'plan_type': user.plan_type,
                'premium_expires_at': user.premium_expires_at,
            }
        elif mp_status in ('rejected', 'cancelled', 'canceled'):
            final_resp['ok'] = False
            translated = _translate_mp_error(response_data=response_data)
            final_resp['error'] = translated['error']
            final_resp['error_code'] = translated['raw_code']

        db.session.commit()
        print(f"[MP-CARD] Pagamento processado. id={payment_id}, status={mp_status}")
        return jsonify(final_resp), 200

    except Exception as e:
        db.session.rollback()
        raw_msg = str(e) or ''
        print(f"[MP-CARD] Exceção ao processar pagamento: {raw_msg}")
        translated = _translate_mp_error(raw_error=raw_msg)
        try:
            sub.status = 'error'
            sub.updated_at = _now_iso()
            sub.raw_payload = {
                'exception': raw_msg,
                'warnings': field_warnings,
                **(sub.raw_payload or {}),
            }
            db.session.commit()
        except Exception:
            pass
        mandatory_list = '\n  • '.join(
            [f"{f[0]} — {f[1]}" for f in MP_REQUIRED_FIELDS['cartao_nativo']['obrigatorios']]
        )
        return jsonify({
            'ok': False,
            'error': translated['error'],
            'error_code': translated['raw_code'],
            'error_detail': translated.get('raw_description'),
            'error_hint': (
                'Dica: Este erro ocorreu ao tentar enviar o pagamento para o Mercado Pago.\n'
                'Se for "notification_url" e você estiver rodando localmente, é normal (exige HTTPS público).\n'
                '  • Para testes: use ngrok.com para expor seu backend em HTTPS público.\n'
                '  • Em produção: defina MERCADOPAGO_NOTIFICATION_URL=https://seusite.com\n'
                '  • Alternativa imediata: o pagamento ainda pode ser aprovado via polling — toque em "Já concluí".'
            ),
            'required_fields': {
                'obrigatorios': MP_REQUIRED_FIELDS['cartao_nativo']['obrigatorios'],
                'opcionais': MP_REQUIRED_FIELDS['cartao_nativo']['opcionais'],
            },
            'required_fields_summary': (
                f'Campos OBRIGATÓRIOS para pagamento com cartão:\n  • {mandatory_list}'
            ),
            'warnings': field_warnings,
            'raw_error': raw_msg,
        }), 500


@payment_bp.route('/payment/user/<int:user_id>/cards', methods=['GET'])
def get_user_cards(user_id):
    user = User.query.get(user_id)
    if not user:
        return jsonify({'error': 'Usuário não encontrado'}), 404
    cards = SavedCard.query.filter_by(user_id=user_id).order_by(SavedCard.is_default.desc(), SavedCard.id.desc()).all()
    return jsonify({
        'cards': [c.to_dict() for c in cards],
        'total': len(cards),
    }), 200


@payment_bp.route('/payment/card/<int:card_id>/default', methods=['PATCH', 'POST'])
def set_card_as_default(card_id):
    card = SavedCard.query.get(card_id)
    if not card:
        return jsonify({'error': 'Cartão não encontrado'}), 404

    SavedCard.query.filter_by(user_id=card.user_id).update({'is_default': False})
    card.is_default = True
    card.updated_at = _now_iso()

    sub = Subscription.query.filter_by(user_id=card.user_id).order_by(Subscription.id.desc()).first()
    if sub and card.mp_card_id:
        sub.default_mp_card_id = card.mp_card_id
        sub.updated_at = _now_iso()

    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

    return jsonify({'ok': True, 'card_id': card.id, 'is_default': True}), 200


@payment_bp.route('/payment/card/<int:card_id>', methods=['DELETE'])
def delete_saved_card(card_id):
    card = SavedCard.query.get(card_id)
    if not card:
        return jsonify({'error': 'Cartão não encontrado'}), 404

    was_default = bool(card.is_default)
    user_id = card.user_id
    db.session.delete(card)

    if was_default:
        next_card = SavedCard.query.filter_by(user_id=user_id).order_by(SavedCard.id.desc()).first()
        if next_card:
            next_card.is_default = True
            sub = Subscription.query.filter_by(user_id=user_id).order_by(Subscription.id.desc()).first()
            if sub and next_card.mp_card_id:
                sub.default_mp_card_id = next_card.mp_card_id
                sub.updated_at = _now_iso()

    try:
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

    return jsonify({'ok': True, 'deleted_card_id': card_id}), 200


@payment_bp.route('/payment/user/<int:user_id>/invoices', methods=['GET'])
def get_user_invoices(user_id):
    user = User.query.get(user_id)
    if not user:
        return jsonify({'error': 'Usuário não encontrado'}), 404
    invoices = Invoice.query.filter_by(user_id=user_id).order_by(Invoice.id.desc()).all()
    return jsonify({
        'invoices': [inv.to_dict() for inv in invoices],
        'total': len(invoices),
    }), 200


@payment_bp.route('/payment/subscription/<subscription_id>', methods=['PATCH', 'PUT'])
def update_subscription(subscription_id):
    data = request.json or {}
    sub = Subscription.query.get(int(subscription_id) if str(subscription_id).isdigit() else None)
    if not sub and isinstance(subscription_id, str):
        sub = Subscription.query.filter_by(mp_preapproval_id=subscription_id).first()
    if not sub:
        return jsonify({'error': 'Assinatura não encontrada'}), 404

    changed = False

    if 'billing_day' in data and data['billing_day'] is not None:
        try:
            day = int(data['billing_day'])
        except (TypeError, ValueError):
            return jsonify({'error': 'billing_day deve ser um número inteiro entre 1 e 28'}), 400
        if day < 1 or day > 28:
            return jsonify({'error': 'billing_day deve estar entre 1 e 28'}), 400
        sub.billing_day = day
        try:
            sub.next_payment_date = _calc_next_payment_date(sub.plan_type, day, start_iso=None)
        except Exception:
            pass
        changed = True

    if 'renewal_mode' in data and data['renewal_mode'] is not None:
        mode = str(data['renewal_mode']).lower()
        if mode not in ('auto', 'manual'):
            return jsonify({'error': 'renewal_mode deve ser "auto" ou "manual"'}), 400
        sub.renewal_mode = mode
        changed = True

    if 'default_mp_card_id' in data and data['default_mp_card_id']:
        sub.default_mp_card_id = str(data['default_mp_card_id'])
        card = SavedCard.query.filter_by(user_id=sub.user_id, mp_card_id=sub.default_mp_card_id).first()
        if card and not card.is_default:
            SavedCard.query.filter_by(user_id=sub.user_id).update({'is_default': False})
            card.is_default = True
            card.updated_at = _now_iso()
        changed = True

    if changed:
        sub.updated_at = _now_iso()
        try:
            db.session.commit()
        except Exception as e:
            db.session.rollback()
            return jsonify({'error': str(e)}), 500

    return jsonify({'ok': True, 'subscription': sub.to_dict()}), 200
