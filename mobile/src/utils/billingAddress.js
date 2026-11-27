/**
 * Endereço de cobrança do usuário.
 *
 * Centraliza os nomes dos campos usados no Perfil (ProfileModal) e no
 * pagamento com cartão (CardPaymentScreen), garantindo que o endereço salvo
 * em um lugar apareça preenchido no outro e vice-versa.
 */

export const BILLING_ADDRESS_FIELDS = [
  'billing_cep',
  'billing_street',
  'billing_number',
  'billing_neighborhood',
  'billing_city',
  'billing_state',
];

/** Monta o objeto de endereço a partir do usuário retornado pela API. */
export const billingAddressFromUser = (user = {}) => ({
  billing_cep: user?.billing_cep || '',
  billing_street: user?.billing_street || '',
  billing_number: user?.billing_number || '',
  billing_neighborhood: user?.billing_neighborhood || '',
  billing_city: user?.billing_city || '',
  billing_state: user?.billing_state || '',
});

/** Junta o formulário de perfil com o endereço de cobrança do usuário. */
export const withBillingAddress = (form = {}, user = {}) => ({
  ...form,
  ...billingAddressFromUser(user),
});

/** Extrai somente os campos de endereço para enviar na atualização do perfil. */
export const pickBillingAddress = (form = {}) => {
  const out = {};
  BILLING_ADDRESS_FIELDS.forEach((field) => {
    out[field] = form?.[field] || '';
  });
  return out;
};

/** Retorna true quando há algum dado de endereço preenchido. */
export const hasBillingAddress = (form = {}) =>
  BILLING_ADDRESS_FIELDS.some((field) => String(form?.[field] || '').trim().length > 0);
