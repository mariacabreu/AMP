import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, Platform,
  ActivityIndicator, AppState, Linking, Modal
} from 'react-native';
import { MaterialCommunityIcons, Ionicons, FontAwesome5 } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import Header from '../Header/Header';
import BottomNav from '../NavBar/BottomNav';
import AMPAlertModal from '../Common/AMPAlertModal';
import axios from 'axios';
import API_BASE_URL from '../../api';
import { getPlanPrice } from '../../utils/planLimits';

const PLAN_LABEL = {
  mensal: 'Mensal',
  trimestral: 'Trimestral',
  anual: 'Anual',
};

const _extractBackendError = (error) => {
  const status = error?.response?.status;
  const resp = error?.response?.data || {};
  const msg = resp?.error || resp?.message || error?.message || '';
  const hint = resp?.error_hint || '';
  const detail = resp?.error_detail || '';
  const allCauses = Array.isArray(resp?.error_all_causes) ? resp.error_all_causes : [];
  const errorType = resp?.error_type || '';

  const typeLabel = {
    card_error: 'ERRO DE CARTÃO',
    field_error: 'DADOS INVÁLIDOS NO FORMULÁRIO',
    notification_error: 'AVISO DE URL DE WEBHOOK',
  }[errorType] || '';

  const _buildHintBlock = (hintText) => {
    if (!hintText) return '';
    const lower = String(hintText).trimStart().slice(0, 30).toLowerCase();
    if (lower.startsWith('sobre') || lower.startsWith('como proceder') || lower.startsWith('dica')) {
      return '\n---\n' + hintText;
    }
    return '\n---\nDica: ' + hintText;
  };

  if (status === 404 || error?.code === 'ERR_NETWORK' || error?.code === 'ECONNABORTED' ||
      (msg && (msg.includes('Network Error') || msg.includes('timeout') || msg.includes('refused')))) {
    return (
      'Não foi possível conectar ao servidor AMP.\n\n' +
      'Possíveis causas:\n' +
      '  • O backend não está rodando em http://127.0.0.1:5000\n' +
      '  • Você está offline\n\n' +
      'Como resolver:\n' +
      '  Abra um terminal em /backend e execute:\n' +
      '  python run.py'
    );
  }

  const pieces = [];
  if (typeLabel) pieces.push(`⚠️  ${typeLabel} ⚠️\n`);
  if (msg) pieces.push(msg);

  if (detail && detail !== msg) {
    pieces.push('\n---\nDetalhe: ' + detail);
  }

  if (allCauses.length) {
    const uniqCauses = allCauses
      .map((c) => String(c).trim())
      .filter((c, i, arr) => c && arr.indexOf(c) === i)
      .filter((c) => msg ? c.toLowerCase() !== msg.toLowerCase() : true)
      .filter((c) => detail ? c.toLowerCase() !== detail.toLowerCase() : true);
    if (uniqCauses.length) {
      pieces.push(
        '\n---\nMotivo(s) exato(s) do Mercado Pago:\n' +
        uniqCauses.slice(0, 6).map((c, i) => `  ${i + 1}. ${c}`).join('\n')
      );
    }
  }

  const hintBlock = _buildHintBlock(hint);
  if (hintBlock) pieces.push(hintBlock);

  if (status === 402 && !errorType && !hint) {
    pieces.push(
      '\n---\n(O pagamento foi rejeitado pelo Mercado Pago. ' +
      'Tente novamente com outros dados ou outra forma de pagamento.)'
    );
  }
  return pieces.join('\n') || 'Verifique sua conexão e tente novamente.';
};

const PaymentMethodsScreen = ({ navigation, route }) => {
  const loggedUser = route.params?.user || { id: 1, full_name: 'Demo User', email: 'demo@amp.com' };
  const planType = route.params?.planType || 'mensal';

  const priceInfo = getPlanPrice(planType);

  const [loading, setLoading] = useState(false);
  const [webViewVisible, setWebViewVisible] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [subscriptionId, setSubscriptionId] = useState(null);
  const [polling, setPolling] = useState(false);
  const [pollCount, setPollCount] = useState(0);
  const [paymentResult, setPaymentResult] = useState(null);
  const [selectedMethod, setSelectedMethod] = useState(null);

  const appStateRef = useRef(AppState.currentState);
  const pollTimerRef = useRef(null);
  const pollTimeoutRef = useRef(null);

  const [alertModalVisible, setAlertModalVisible] = useState(false);
  const [alertModalData, setAlertModalData] = useState({
    type: 'success',
    title: '',
    message: '',
    confirmButtonText: 'Ok',
    onConfirm: () => setAlertModalVisible(false),
  });

  const showAlert = (type, title, message, onConfirm) => {
    setAlertModalData({
      type,
      title,
      message,
      confirmButtonText: 'Ok',
      onConfirm: onConfirm || (() => setAlertModalVisible(false)),
    });
    setAlertModalVisible(true);
  };

  const showSuccessAlert = (plan, expiresAt) => {
    const dateStr = expiresAt ? expiresAt.slice(0, 10).split('-').reverse().join('/') : '';
    showAlert(
      'success',
      'Pagamento Aprovado! 🎉',
      `Seu plano ${PLAN_LABEL[plan] || plan} foi ativado com sucesso.` +
      (dateStr ? `\nExpira em: ${dateStr}` : '') +
      `\n\nAproveite todos os benefícios Premium do AMP!`,
      () => {
        setAlertModalVisible(false);
        if (navigation?.canGoBack?.()) {
          navigation.goBack();
        }
      }
    );
  };

  const showPendingAlert = () => {
    showAlert(
      'info',
      'Pagamento em Processamento',
      'Seu pagamento está sendo processado pelo Mercado Pago.\n\n' +
      'Caso tenha pago via PIX ou boleto, pode levar alguns minutos para ser confirmado.\n\n' +
      'Assim que aprovado, seu Premium será ativado automaticamente.',
      () => {
        setAlertModalVisible(false);
        if (navigation?.canGoBack?.()) {
          navigation.goBack();
        }
      }
    );
  };

  const showErrorAlert = (msg) => {
    showAlert(
      'error',
      'Ops! Algo deu errado',
      msg || 'Não foi possível concluir o pagamento.\n\nTente novamente ou entre em contato com o suporte.',
      () => setAlertModalVisible(false)
    );
  };

  const clearTimers = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }
  };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (appStateRef.current.match(/inactive|background/) && nextAppState === 'active') {
        if (subscriptionId && !paymentResult) {
          startPolling();
        }
      }
      appStateRef.current = nextAppState;
    });
    return () => {
      subscription?.remove?.();
      clearTimers();
    };
  }, [subscriptionId, paymentResult]);

  useEffect(() => {
    return () => clearTimers();
  }, []);

  const handleStartPayment = async () => {
    if (!selectedMethod) {
      showAlert(
        'info',
        'Selecione uma forma de pagamento',
        'Escolha entre Crédito, Débito ou PIX para prosseguir.',
        () => setAlertModalVisible(false)
      );
      return;
    }

    if (selectedMethod === 'credit') {
      navigation.navigate('CreditPayment', { user: loggedUser, planType });
      return;
    }
    if (selectedMethod === 'debit') {
      navigation.navigate('DebitPayment', { user: loggedUser, planType });
      return;
    }
    if (selectedMethod === 'pix') {
      setLoading(true);
      try {
        const res = await axios.post(`${API_BASE_URL}/payment/create-subscription`, {
          user_id: loggedUser?.id,
          plan_type: planType,
        }, { timeout: 20000 });
        const data = res.data || {};
        const url = data.init_point || data.sandbox_init_point || '';
        const subId = data.subscription_id || null;
        const isFallback = !!data.sandbox_fallback;
        if (!url && !isFallback) {
          showErrorAlert('Não foi possível gerar o link de pagamento.');
          return;
        }
        setSubscriptionId(subId);
        setLoading(false);
        navigation.navigate('QRCode', {
          user: loggedUser,
          planType,
          subscriptionId: subId,
          pixUrl: url,
          sandboxFallback: isFallback,
        });
      } catch (err) {
        setLoading(false);
        console.error('Erro ao criar assinatura PIX:', err);
        showErrorAlert(_extractBackendError(err));
      }
      return;
    }

    setLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/payment/create-subscription`, {
        user_id: loggedUser?.id,
        plan_type: planType,
      }, { timeout: 20000 });

      const data = res.data || {};
      const url = data.init_point || data.sandbox_init_point || '';
      const subId = data.subscription_id || null;
      const isFallback = !!data.sandbox_fallback;

      if (!url && !isFallback) {
        showErrorAlert('Não foi possível gerar o link de pagamento.');
        return;
      }

      setSubscriptionId(subId);
      if (url) {
        setCheckoutUrl(url);
        setWebViewVisible(true);
      } else if (isFallback && subId) {
        setTimeout(() => activateFallback(subId), 400);
      }
    } catch (err) {
      console.error('Erro ao criar assinatura:', err);
      showErrorAlert(_extractBackendError(err));
    } finally {
      setLoading(false);
    }
  };

  const activateFallback = async (subId) => {
    try {
      let respData;
      try {
        const res = await axios.post(`${API_BASE_URL}/payment/activate-fallback/${subId}`, {}, { timeout: 15000 });
        respData = res.data || {};
      } catch (err) {
        const errResp = err?.response?.data || {};
        if (err?.response?.status === 202 || errResp?.ok === true) {
          respData = errResp;
        } else {
          throw err;
        }
      }

      if (respData?.activated && respData?.user?.is_premium) {
        const userData = respData.user;
        setPaymentResult({ status: respData.status || 'authorized' });
        showSuccessAlert(userData.plan_type || planType, userData.premium_expires_at);
        return;
      }

      if (respData?.ok === false && respData?.status && ['rejected', 'cancelled', 'canceled'].includes(respData.status)) {
        showErrorAlert(
          (respData.error || 'O pagamento não foi aprovado pelo Mercado Pago.') +
          '\n\nTente novamente com outra forma de pagamento.'
        );
        return;
      }

      try {
        const status = await axios.get(`${API_BASE_URL}/payment/status/${subId}?sync=true`, { timeout: 10000 });
        const userData = status.data?.user || {};
        const sub = status.data?.subscription || {};
        const s = (sub.status || '').toLowerCase();
        if (userData.is_premium || s === 'approved' || s === 'authorized') {
          setPaymentResult({ status: s });
          showSuccessAlert(userData.plan_type || planType, userData.premium_expires_at);
          return;
        }
      } catch (e) {
        console.error('Erro ao consultar status após fallback:', e);
      }

      showErrorAlert(
        respData?.message ||
        'Pagamento ainda em processamento.\n\nToque novamente em "Já concluí o pagamento" daqui a pouco, ou aguarde a atualização automática.'
      );
    } catch (err) {
      console.error('Fallback erro:', err);
      showErrorAlert(_extractBackendError(err));
    }
  };

  const startPolling = () => {
    if (!subscriptionId || polling) return;
    setPolling(true);
    setPollCount(0);

    pollTimerRef.current = setInterval(async () => {
      setPollCount((c) => c + 1);
      try {
        const res = await axios.get(
          `${API_BASE_URL}/payment/status/${subscriptionId}?sync=true`,
          { timeout: 10000 }
        );
        const status = (res.data?.subscription?.status || '').toLowerCase();
        const user = res.data?.user || {};

        if (status === 'authorized' || status === 'approved') {
          clearTimers();
          setPolling(false);
          setPaymentResult({ status });
          showSuccessAlert(user.plan_type || planType, user.premium_expires_at);
        } else if (status === 'cancelled' || status === 'canceled') {
          clearTimers();
          setPolling(false);
          setPaymentResult({ status: 'cancelled' });
          showAlert(
            'info',
            'Pagamento Cancelado',
            'O pagamento não foi concluído. Tente novamente quando quiser.',
            () => setAlertModalVisible(false)
          );
        }
      } catch (e) {
        console.error('Polling erro:', e?.message);
      }
    }, 3000);

    pollTimeoutRef.current = setTimeout(() => {
      clearTimers();
      setPolling(false);
      if (!paymentResult) {
        setPaymentResult({ status: 'pending' });
        showPendingAlert();
      }
    }, 180000);
  };

  const handleWebViewNavigationStateChange = (navState) => {
    const url = navState?.url || '';
    if (!url) return;
    const low = url.toLowerCase();
    if (
      low.startsWith('amp://payment/success') ||
      low.includes('collection_status=approved') ||
      low.includes('status=approved')
    ) {
      setWebViewVisible(false);
      startPolling();
    } else if (
      low.startsWith('amp://payment/failure') ||
      low.includes('collection_status=rejected') ||
      low.includes('status=rejected')
    ) {
      setWebViewVisible(false);
      showAlert(
        'error',
        'Pagamento Recusado',
        'O Mercado Pago recusou o pagamento.\n\nVerifique os dados e tente novamente, ou use outra forma de pagamento (PIX, boleto, outro cartão).',
        () => setAlertModalVisible(false)
      );
    } else if (low.startsWith('amp://payment/pending')) {
      setWebViewVisible(false);
      setPaymentResult({ status: 'pending' });
      showPendingAlert();
    }
  };

  const handleCloseWebView = () => {
    setWebViewVisible(false);
    if (subscriptionId && !paymentResult) {
      startPolling();
    }
  };

  return (
    <View style={styles.container}>
      <Header showIcons={false} />

      <View style={styles.mainContent}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={true}
          scrollEnabled={true}
        >
          <View style={styles.titleRow}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
              <Ionicons name="arrow-back" size={24} color="#000" />
            </TouchableOpacity>
            <Text style={styles.screenTitle}>PAGAMENTO SEGURO</Text>
          </View>

          <View style={styles.planSummaryCard}>
            <View style={styles.planSummaryRow}>
              <MaterialCommunityIcons name="crown" size={28} color="#FFCF00" />
              <View style={{ marginLeft: 12, flex: 1 }}>
                <Text style={styles.planSummaryTitle}>Plano {PLAN_LABEL[planType] || planType} - AMP Premium</Text>
                <Text style={styles.planSummaryDesc}>
                  Assinatura recorrente automática. Cancele quando quiser.
                </Text>
              </View>
            </View>
            <View style={styles.priceSeparator} />
            <View style={styles.planSummaryTotalRow}>
              <Text style={styles.totalLabel}>Total a pagar</Text>
              <View style={{ alignItems: 'flex-end' }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                  <Text style={styles.currencySymbol}>R$</Text>
                  <Text style={styles.priceValue}>{priceInfo.display}</Text>
                </View>
                <Text style={styles.recurrenceLabel}>
                  {planType === 'mensal' ? 'a cada mês' : planType === 'trimestral' ? 'a cada 3 meses' : 'a cada 12 meses'}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.methodCard}>
            <View style={styles.methodHeaderRow}>
              <FontAwesome5 name="credit-card" size={26} color="#FFCF00" />
              <View style={{ marginLeft: 12, flex: 1 }}>
                <Text style={styles.methodTitle}>Checkout Mercado Pago</Text>
                <Text style={styles.methodDesc}>
                  100% seguro. Escolha como pagar:
                </Text>
              </View>
            </View>

            <View style={styles.brandsRow}>
              <TouchableOpacity
                style={[styles.brandChip, selectedMethod === 'credit' && styles.brandChipSelected]}
                onPress={() => setSelectedMethod('credit')}
                activeOpacity={0.8}
              >
                <FontAwesome5 name="cc-visa" size={22} color={selectedMethod === 'credit' ? '#FFF' : '#1A1F71'} />
                <Text style={[styles.brandText, selectedMethod === 'credit' && styles.brandTextSelected]}>Crédito</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.brandChip, selectedMethod === 'debit' && styles.brandChipSelected]}
                onPress={() => setSelectedMethod('debit')}
                activeOpacity={0.8}
              >
                <FontAwesome5 name="cc-mastercard" size={22} color={selectedMethod === 'debit' ? '#FFF' : '#EB001B'} />
                <Text style={[styles.brandText, selectedMethod === 'debit' && styles.brandTextSelected]}>Débito</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.brandChip, selectedMethod === 'pix' && styles.brandChipSelected]}
                onPress={() => setSelectedMethod('pix')}
                activeOpacity={0.8}
              >
                <MaterialCommunityIcons name="rhombus-split" size={22} color={selectedMethod === 'pix' ? '#FFF' : '#32BCAD'} />
                <Text style={[styles.brandText, selectedMethod === 'pix' && styles.brandTextSelected]}>PIX</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.securityRow}>
              <MaterialCommunityIcons name="shield-check" size={18} color="#28A745" />
              <Text style={styles.securityText}>
                Ambiente protegido pelo Mercado Pago. Nenhum dado do seu cartão é armazenado pelo AMP.
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.payButton, loading && { opacity: 0.6 }]}
            onPress={handleStartPayment}
            disabled={loading}
            activeOpacity={0.8}
          >
            {loading ? (
              <>
                <ActivityIndicator size="small" color="#000" style={{ marginRight: 10 }} />
                <Text style={styles.payButtonText}>Preparando checkout...</Text>
              </>
            ) : (
              <>
                <MaterialCommunityIcons name="lock-check" size={22} color="#000" style={{ marginRight: 10 }} />
                <Text style={styles.payButtonText}>Pagar R$ {priceInfo.display}</Text>
              </>
            )}
          </TouchableOpacity>

          {polling && (
            <View style={styles.pollingRow}>
              <ActivityIndicator size="small" color="#FFCF00" />
              <Text style={styles.pollingText}>
                Aguardando confirmação do pagamento... ({pollCount * 3}s)
              </Text>
            </View>
          )}

          <View style={styles.footerSpace} />
        </ScrollView>
      </View>

      <TouchableOpacity style={styles.fab}>
        <View style={styles.fabInner}>
          <MaterialCommunityIcons name="steering" size={24} color="#FFCF00" />
        </View>
      </TouchableOpacity>

      <BottomNav navigation={navigation} user={loggedUser} activeScreen="Home" />

      <Modal
        visible={webViewVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={handleCloseWebView}
      >
        <View style={{ flex: 1, backgroundColor: '#fff' }}>
          <View style={styles.webviewHeaderBar}>
            <TouchableOpacity onPress={handleCloseWebView} style={styles.webviewCloseBtn}>
              <Ionicons name="close" size={24} color="#000" />
              <Text style={styles.webviewCloseText}>Fechar</Text>
            </TouchableOpacity>
            <Text style={styles.webviewTitle}>Checkout Mercado Pago</Text>
            <View style={{ width: 70 }} />
          </View>
          {checkoutUrl ? (
            <WebView
              source={{ uri: checkoutUrl }}
              style={{ flex: 1 }}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              startInLoadingState={true}
              onNavigationStateChange={handleWebViewNavigationStateChange}
              onShouldStartLoadWithRequest={(req) => {
                const low = (req.url || '').toLowerCase();
                if (low.startsWith('amp://')) {
                  handleWebViewNavigationStateChange({ url: req.url });
                  return false;
                }
                return true;
              }}
              renderLoading={() => (
                <View style={styles.webviewLoader}>
                  <ActivityIndicator size="large" color="#FFCF00" />
                  <Text style={{ marginTop: 10, color: '#666' }}>
                    Carregando checkout seguro...
                  </Text>
                </View>
              )}
            />
          ) : null}
        </View>
      </Modal>

      <AMPAlertModal
        visible={alertModalVisible}
        type={alertModalData.type}
        title={alertModalData.title}
        message={alertModalData.message}
        confirmButtonText={alertModalData.confirmButtonText}
        onConfirm={alertModalData.onConfirm}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#ffffff',
    ...Platform.select({
      web: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      },
      default: { flex: 1 },
    }),
  },
  mainContent: { flex: 1 },
  scrollView: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 120,
    maxWidth: 500,
    width: '100%',
    alignSelf: 'center',
    flexGrow: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    position: 'relative',
    width: '100%',
  },
  backButton: { position: 'absolute', left: 0 },
  screenTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#000000',
    textAlign: 'center',
  },
  planSummaryCard: {
    marginTop: 20,
    backgroundColor: '#FFF8D6',
    borderRadius: 16,
    padding: 20,
    borderWidth: 2,
    borderColor: '#FFCF00',
  },
  planSummaryRow: { flexDirection: 'row', alignItems: 'center' },
  planSummaryTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#000',
  },
  planSummaryDesc: {
    fontSize: 13,
    color: '#666',
    marginTop: 3,
  },
  priceSeparator: {
    height: 1,
    backgroundColor: '#FFCF00',
    marginVertical: 16,
    opacity: 0.4,
  },
  planSummaryTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalLabel: { fontSize: 15, color: '#333', fontWeight: '600' },
  currencySymbol: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000',
    marginTop: 4,
    marginRight: 3,
  },
  priceValue: { fontSize: 28, fontWeight: '900', color: '#000', lineHeight: 32 },
  recurrenceLabel: {
    fontSize: 12,
    color: '#888',
    marginTop: 2,
  },
  methodCard: {
    marginTop: 20,
    backgroundColor: '#2C2C2C',
    borderRadius: 16,
    padding: 22,
  },
  methodHeaderRow: { flexDirection: 'row', alignItems: 'center' },
  methodTitle: { fontSize: 17, fontWeight: '800', color: '#FFF' },
  methodDesc: { fontSize: 13, color: '#CCC', marginTop: 3 },
  brandsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 18,
    gap: 10,
  },
  brandChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 30,
    gap: 6,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  brandChipSelected: {
    backgroundColor: '#FFCF00',
    borderColor: '#000000',
  },
  brandText: { fontSize: 13, fontWeight: '700', color: '#2C2C2C' },
  brandTextSelected: { color: '#000000' },
  securityRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 18,
    backgroundColor: '#FFFFFF10',
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  securityText: {
    flex: 1,
    fontSize: 12,
    color: '#DDD',
    lineHeight: 17,
  },
  payButton: {
    marginTop: 24,
    backgroundColor: '#FFCF00',
    borderRadius: 14,
    paddingVertical: 17,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 6,
  },
  payButtonText: {
    color: '#000',
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  pollingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    marginTop: 18,
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 30,
    backgroundColor: '#F5F5F5',
  },
  pollingText: {
    fontSize: 13,
    color: '#555',
    fontWeight: '600',
  },
  footerSpace: { height: 40 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 90,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#2C2C2C',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    zIndex: 10,
  },
  fabInner: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#FFCF00',
    justifyContent: 'center',
    alignItems: 'center',
  },
  webviewHeaderBar: {
    height: Platform.OS === 'ios' ? 80 : 56,
    paddingTop: Platform.OS === 'ios' ? 30 : 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    backgroundColor: '#FFCF00',
    borderBottomWidth: 1,
    borderBottomColor: '#0000001A',
  },
  webviewCloseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    width: 70,
  },
  webviewCloseText: {
    marginLeft: 4,
    fontSize: 14,
    fontWeight: '700',
    color: '#000',
  },
  webviewTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#000',
    flex: 1,
    textAlign: 'center',
  },
  webviewLoader: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default PaymentMethodsScreen;
