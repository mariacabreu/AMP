# Especificação — Sistema de Assinatura Premium Recorrente + Gerenciamento de Cartões

**Data:** 2026-09-27

## 1. Problema

Atualmente o AMP possui apenas o fluxo de aquisição inicial (cartão → ativa Premium) existe como pagamento avulso. Falta ao usuário:

- Visibilidade completa da data de vencimento/próximo débito recorrente
- Escolher/cadastrar dia de vencimento (billing day)
- Salvar múltiplos cartões, escolher qual usar, remover
- Alterar ciclo de cobrança (mensal ↔ trimestral ↔ anual) com recorrência real Mercado Pago
- Parcelar o plano anual no cartão de crédito
- Cancelar a recorrência a qualquer momento (sem perder acesso antes do fim do período pago)
- Ver o hitórico de faturas pagas/pendentes

## 2. Usuários-Alvo
- Usuário Free (quer contratar Premium, salvar cartão, escolher ciclo, parcelas)
- Usuário Premium ativo (quer cancelar, ver próximo débito, trocar cartão, trocar plano)
- Usuário com múltiplos cartões cadastrados (gerenciar cartões)

## 3. Objetivos
Fornecer uma experiência completa de assinatura recorrente dentro do app (Frontend Web + Mobile), visando recorrência real no Mercado Pago e gestão de múltiplos cartões (PCI safe, só referências).

## 4. Não-Objetivos (fora de escopo)
- Não implementar integração de boleto/Pix recorrente (somente cartão de crédito e débito já existem)
- Não implementar reembolso automático (apenas exibir status de fatura; reembolso manual por suporte
- Não migrar assinaturas antigas já pagas (difícil idêntica MP (serão lida via `raw_payload)
- Não implementar backend de faturação avulsa (fora recorrência MP)

## 5. Requisitos Funcionais

### RF1 — Tela "Gerenciamento de Assinatura" (SubscriptionManagerScreen)
1. Mostrar status Premium atual Plano atual|Nome plano Premium Trimestral
2. Próximo débito (calcular a partir de hoje + duração ciclo
3. Data expiração Premium
4. Cartão usado (últimos 4 dígitos + bandeira + nome titular)
5. Botões: Alterar Plano, Alterar Cartão, Parcelas (só anual), Cancelar Assinatura, Histórico
6. Exibir billing_day (dia de débito) e permitir editar (1..31)

### RF2 — Ciclos Recorrentes no Mercado Pago (Preapproval)
1. Ao contrato mensal: débito todo mês no mesmo billing_day
2. contrato trimestral: débito a cada 3 meses
3. contrato anual: débito a cada 12 meses (parcelável 1..12)
4. Cancelamento no MP atualiza status no DB via webhook

### RF3 — Múltiplos Cartões Salvos (PCI safe)
1. Sempre armazenar PAN/cvv no backend
2. Persistir bandeira, final 4 dígitos, titular, validade, `mp_customer_id`, `mp_card_id`
3. 1 cartão default por usuário
4. Adicionar novo cartão via tokenização Mercado Pago
5. Remover cartão (apenas se não for o único default.
6. Trocar cartão default
7. Listar todos os cartões do usuário com status padrão sinalizado

### RF4 — Parcelamento Plano Anual
1. Plano anual: permitir 1..12 parcelas (apenas crédito; débito permanece 1x)
2. parcelamento inicial e também das próximas cobranças anuais (mesma quantidade)
3. salvar na tabela subscription
4. parcelas inválidas para mensal/trimestral (forçar 1)

### RF5 — Billing Dia de Vencimento
1. Permitir usuário escolher billing_day (1..31)
2. dias 29,30,31 → em meses curtos → ajustar para último dia útil do mês via MP
3. Ao alterar billing_day durante vigente, novo valor nas próximas cobranças (ciclo corrente não muda)
4. novo contrato sem billing_day → usar dia da contratação

### RF6 — Cancelamento
1. Cancelar no via API MP: status subscription = cancelled
2. Premium permanece até o final do período pago (não revogar acesso)
3. Persistir notificação explicativa ao usuário
4. Mostrar aviso "acesso Premium valido até DD/MM/AAAA"

### RF7 — Histórico de Faturas / Invoice
1. Tabela invoice com histórico todas as cobranças (pagas, pendentes, reembolsadas, canceladas, vencidas)
2. Listar na tela: data, valor, plano, status, número fatura, método pagamento, parcelas
3. Sincronizar ao abrir a tela via MP se necessário

### RF8 — Pontos de Entrada
1. SettingsScreen → seção premium "Assinatura" acima notificações
2. ProfileModal → clicar no badge Premium abre a tela

### RF9 — Validação
1. Parcelamento máximo anual depende do cartão (MP retorna se permite)
2. billing_day deve ser 1..31
3. Remover cartão default apenas se existir outro cartão (ou não permitir)

## 6. Requisitos Não Funcionais

### RNF1 — Conformidade PCI
- Backend NUNCA armazenar número cartão, cvv, track data
- Somente dados de token MP `card_id`, `customer_id`, finais, bandeira, validade

### RNF2 — Performance
- Tela carrega 1 requisição GET `/details`
- Cartões e invoices carregam lazy

### RNF3 — UX Offline / Erros
- Tratar timeout MP indisponível: mostrar estado fallback (informar usuário)
- Erro 2005 notification_url retorna HTTP 202 aceito (como já implementado)

### RNF4 — Fallback Sandbox
- Se sandbox e pagamento rejeitado: ativar Premium demo (como já está)

## 7. Restrições / Dependências
- SDK Mercado Pago Python
- Flask + SQLAlchemy (SQLite local, PostgreSQL Supabase em produção)
- React Native Web (Expo) com Platform.*.js/native.js

## 8. Questões em Aberto (resolvidas)
Q1: Parcelamento Anual máximo → até 12x (confirmado pelo usuário)
Q2: billing_day padrão → dia da contratação (confirmado)
Q3: Local telas → Settings + ProfileModal (confirmado)

## 9. Critérios de Aceitação (rule / rubric)

### AC-rule-01 | rule: A tela SubscriptionManagerScreen exibe corretamente plano, próximo débito e billing_day
Passo:
- Fazer login usuário Premium
- Chamar GET `/payment/subscription/details/<id>
- Observar:
  - `plan_type`, `premium_expires_at`, `billing_day`, `next_payment_date`, saved card last4 e brand
Condição de passe: Todos os valores mostram valores e mostrados sem null e coincidem com tabelas
- fonte de evidência: tela + retorno da API

### AC-rule-02 | rule: Adicionar cartão novo salva em SavedCard e marca default corretamente
Passo:
- Chamar POST `/payment/subscription/save-card/<id_user>` com token MP válido
- GET `/payment/cards/<id_user>`:
- Condição de passe: aparece e `is_default=true` e não guardar PAN/CVV
- Evidência: tabela SavedCard no DB + retorno JSON

### AC-rule-03 | rule: Parcelamento Anual respeita limites (1-12, outros planos 1
Passo:
- Tentar salvar subscription com mensal e installment=3
- Condição de passe: API força 1 e retorna warning
- Anual com installment=12 deve salvar corretamente
- Evidência: retorno endpoint + coluna installments_count

### AC-rule-04 | rule: billing_day entre 1 e 31 é salvo e propagado para preapproval MP
Passo:
- POST `/update-billing-day` com dia 28
- subscription.billing_day = 28
- Evidência: tabela + sdk.preapproval.update OK

### AC-rule-05 | rule: Cancelar assinatura cancela no MP, mas Premium continua até fim do ciclo
Passo:
- POST `/cancel/<id>` subscription ativa
- DB subscription.status = cancelled
- user.is_premium = True até data expira
- Evidência: user.premium_expires_at não é null futuro

### AC-rule-06 | rule: Múltiplos cartões listam com default destacado; troca default funciona; exclusão exige não-default
Passo:
- 2 cartões cadastrados → GET `/cards` → 1 default, 1 não
- POST `/set-default-card/<não-default>` → ambos os rotacionam
- Tentar DELETE no cartão default → erro 400
- Evidência: resposta HTTP

### AC-rule-07 | rule: Histórico de invoices lista faturas com status
Passo:
- Criar 2+ payments com subscription
- Invoices gravadas em tela
- Evidência: list invoices

### AC-rule-08 | rule: Entry points na Settings e ProfileModal navegam para tela
Passo:
- Abrir Settings → clicar "Minha Assinatura" → navega para SubscriptionManager
- Abrir profile modal → clicar badge Premium → navega
- Evidência: rotas no App.js/screens

### AC-rubric-09 | rubric: Coerência visual da tela com o design system existente
- Escala 0-2
- 0: quebra design, 1: funcional mas inconsistente
- 1 ok, 2: idêntico SectionCard, MenuItem, AMPAlertModal, estilos e existentes
- Fonte evidência: screenshot / tela comparativo ao Settings
- Passe em ≥ 1.5 (média)

### AC-rubric-10 | rubric: Clareza informativa sobre recorrência para usuário
- Escala 0..2
- 0: não explica nada
- 1: explica próximo débito
- 2: explica billing_day, cartão default, ciclo, parcelas, cancelamento
- Passe ≥ 1.5

### AC-rule-11 | rule: PCI compliance: nenhuma coluna/rota recebe PAN/CVV
- Passo: grep por colunas pan, cvv, full PAN não podem existir;
- Evidência: code review models + requests
