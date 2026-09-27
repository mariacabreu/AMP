# Plano de Implementação — Assinatura Premium Recorrente

Pasta: `.trae/specs/subscription-config-20260927-182819`

---

## Task 1: Modelos de banco e migração (SavedCard, Invoice, campos novos em Subscription/User)
Status: pending

### Descrição
Estender models.py com tabelas novas e campos adicionais para gerenciar cartões e faturas.

### Mudanças
1. Criar modelo `SavedCard`
2. Criar modelo `Invoice`
3. Adicionar campos novos em Subscription: billing_day, next_payment_date, installments_count, renewal_mode, mp_customer_id, default_mp_card_id
4. Adicionar campo User.mp_customer_id opcional
5. Criar relacionamentos User → SavedCards (1:N), Subscription → Invoices (1:N)
6. Criar tabela relation to_dict() para serializar tudo nas classes

### Dependências
Nenhuma (primeira task)

### Test Requirements
- TR-rule-1.1 / rule: SQLite/Supabase migrations em __init__ cria tabelas sem erro ao reiniciar Flask
  - Pass condition: py run.py inicia sem exception "no such table"
  - Evidence: stdout Flask logs no terminal
- TR-rule-1.2 / rule: User.subscriptions, User.saved_cards, Subscription.invoices relacionamentos acessíveis
  - Condição: query.all() retorna [] em cada relação
  - Evidence: DB inspector
- TR-rule-1.3 / rule: SavedCard não tem nenhuma coluna cvv, pan, full_number_card (PCI)
  - Condição: inspect modelos.sqlalchemy has no models retorna sem pan/cvv
  - Evidence: code review

---

## Task 2: Helpers MP internos no payment_routes.py
Status: pending

### Descrição
Adicionar helpers:
- `_get_or_create_mp_customer(user)
- `_save_sdk_functions: auto_recurring_params(plan_type, installments, billing_day)
- `_sync_subscription_calc_next_payment_date(plan_type, billing_day, start_date=None)
- `_upsert_invoice_from_payment_mp(payment_resp, subscription)

### Dependências
Task 1

### Test Requirements
- TR-rule-2.1 / rule: billing_day ajusta corretamente próximo mês de fevereiro (29,30,31 para último dia fevereiro ajusta último dia
  - Evidence: unitário)
  - Condição de passe: 31/01 → 28/02 (ano não bissexto e 29/02 bissexto; output correto
- TR-rule-2.2 / rule: customer_id MP é criado se não existir
  - Condição de passe: primeira chamada cria MP customer.create
  - Evidência: sdk.customer().create() chamado 1 vez
- TR-rule-2.3 / rubric: helper naming pattern igual a frequência recorrente

---

## Task 3: Endpoints backend gerenciamento cartões
Status: pending

### Descrição
Implementar:
- GET `/payment/subscription/details/<user_id>` → retorna aggregate tudo
- GET `/payment/cards/<user_id>` → lista cartões
- POST `/payment/subscription/save-card/<user_id>` → recebe mp card_id, salva cartão
- POST `/payment/subscription/set-default-card/<user_id>/<card_id>` → marca default
- DELETE `/payment/cards/<user_id>/<card_id>` → excluir cartão, exceto se for default único
- POST `/payment/subscription/update-billing-day/<user_id>` → atualiza billing_day
- POST `/payment/subscription/change-plan/<user_id>` → muda plano (mensal ↔ trimestral ↔ anual
- POST `/payment/subscription/change-installments/<user_id>` → atualiza parcelas apenas anual
- POST `/payment/subscription/cancel/<user_id>` → cancel subscription (unifica existente
- GET `/payment/subscription/invoices/<user_id>` → lista invoices

### Dependências
Task 1, Task 2

### Test Requirements
- TR-rule-3.1 | rule: details retorna json com subscription, saved_cards, plan_details, billing_day, next_payment
- TR-rule-3.2 | rule: save-card grava SavedCard sem CVV/PAN
- TR-rule-3.3 | rule: set-default-card não permite 2 default para mesmo usuário (update old
- TR-rule-3.4 | rule: delete card default: HTTP 400 com erro
- TR-rule-3.5 | rule: change-plan mensal → trimestral → anual apenas válidos, invalidos → HTTP 400
- TR-rule-3.6 | rule: parcelas>1 em não-anual: warning e parcela=1
- TR-rule-3.7 | rule: cancelar assinatura: cancela no MP status→user continua is_premium=True até data pagos expira
- TR-rule-3.8 | rule: invoices retorna data, amount, status, subscription_id
- TR-rubric-3.9 | rubric: Respostas tratam erros MP (MP indisponível) em 400/500 e mensagens humanas
---

## Task 4: Frontend SubscriptionManagerScreen
Status: pending

### Descrição
Criar `mobile/src/components/Premium/SubscriptionManagerScreen.js`

Tela:

1. Header + BottomNav. Header:
- HeroCard: premium_expires_at, next_payment_date, billing_day, card last4
- 4 dígitos bandeira, nome titular
- Section configuração billing_day picker dias 1..31
- Section cartões: lista cartões com set_default, remove, add
- Section trocar plano / parcelas (anual)
- Section invoices histórico
- Section cancelar

### Dependências
Task3

### Test Requirements
- TR-rule-4.1 | rule: carrega com user Premium com details no didMount
- TR-rule-4.2 | rule: botão alterar cartão navega para CardManager
- TR-rule-4.3 | rule: billing day picker grava e atualiza UI
- TR-rule-4.4 | rule: parcelas visíveis apenas plano anual
- TR-rule-4.5 | rule: cancelar abre modal confirmar e mostra "valido até"
- TR-rubric-4.6 | rubric: design consistente com Settings/MenuItem
- TR-rubric-4.7 | rubric: layout em mobile.web.js/native.js separados web responsivo

---

## Task 5: Frontend CardManagerScreen + salvar cartão
Status: pending

### Descrição
- Criar `mobile/src/components/Premium/CardManagerScreen.js`

Funcionalidades:
1. Listar cartões com final 4, bandeira, validade
2. Botão default badge ✓
3. Remover cartão
4. Adicionar novo cartão via MercadoPagoTokenizer + save-card endpoint

### Dependências
Task 4 (parcial, Task 3 endpoints

### Test Requirements
- TR-rule-5.1 | rule: lista cartões a partir cards endpoint
- TR-rule-5.2 | rule: add novo cartão chama save-card e adiciona na lista
- TR-rule-5.3 | rule: setar default chama set-default-card endpoint
- TR-rule-5.4 | rule: remover cartão apenas se não for default único → bloqueado
- TR-rule-5.5 | rule: UI marca default destacado em tela subscription manager atualiza

---

## Task 6: Entry points Settings + ProfileModal
Status: pending

### Descrição
1. SettingsScreen.js adicionar SectionCard Assinatura acima notificações
2. ProfileModal badge Premium → onPress leva SubscriptionManager
3. Registrar telas novas em App.js nav
4. Idioma/rotas PremiumPlanScreen, PaymentMethods, etc navegar para SubscriptionManager quando for usuário Premium

### Dependências
Task4, Task5

### Test Requirements
- TR-rule-6.1 | rule: Settings carrega SectionCard Assinatura Visível para free e Premium, porém para Premium mostra detalhes plano
- TR-rule-6.2 | rule: ProfileModal clicar corretamente navigate
- TR-rule-6.3 | rule: todos navigation.navigate funciona

---

## Task 7: Testes de lint, check
Status: pending

### Descrição
- getDiagnostics
- npm run typecheck or web compilação sem erros
- endpoint /details retorna json esperado
- app faz request sucesso

### Dependências
Todas tasks 1-6

### Test Requirements
- TR-rule-7.1 | rule: getDiagnostics sem erros críticos
- TR-rule-7.2 | rule: expo web build web responde
- TR-rule-7.3 | rule: login usuário com credentials consegue login
- TR-rule-7.4 | rule: api 500 errors
