import React, { useState, useEffect, useRef } from 'react';
import { View, Text, Image, StyleSheet, TouchableOpacity, ScrollView, Platform, Modal, ActivityIndicator, Clipboard, Share } from 'react-native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import axios from 'axios';
import API_BASE_URL from '../../api';
import Header from '../Header/Header';
import AMPAlertModal from '../Common/AMPAlertModal';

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

const _getPaymentMethodMeta = (paymentType = 'pix') => {
  const isDebit = paymentType === 'debit_card';
  const isCredit = paymentType === 'credit_card';
  if (isDebit) {
    return {
      label: 'cartão de débito',
      screenTitle: 'STATUS DO CARTÃO',
      infoTitle: 'Pagamento com cartão de débito',
      infoSubtitle: 'Seu pagamento foi enviado ao Mercado Pago. Se a cobrança já apareceu no banco, toque em "Verificar status do pagamento".',
      primaryButton: 'Verificar status do pagamento',
      confirmTitle: 'Pagamento no débito concluído?',
      confirmText: 'Você já autorizou o pagamento no cartão de débito?\n\nAo confirmar, vamos consultar o status no Mercado Pago.',
      confirmButton: 'Sim, verificar status',
      emptyTitle: 'Pagamento no débito enviado',
      emptySubtitle: 'Acompanhe a aprovação do cartão e atualize o status quando quiser.',
    };
  }
  if (isCredit) {
    return {
      label: 'cartão de crédito',
      screenTitle: 'STATUS DO CARTÃO',
      infoTitle: 'Pagamento com cartão de crédito',
      infoSubtitle: 'Seu pagamento foi enviado ao Mercado Pago. Se a cobrança já apareceu no cartão, toque em "Verificar status do pagamento".',
      primaryButton: 'Verificar status do pagamento',
      confirmTitle: 'Pagamento no crédito concluído?',
      confirmText: 'Você já concluiu o pagamento no cartão de crédito?\n\nAo confirmar, vamos consultar o status no Mercado Pago.',
      confirmButton: 'Sim, verificar status',
      emptyTitle: 'Pagamento no crédito enviado',
      emptySubtitle: 'Acompanhe a confirmação do cartão e atualize o status quando quiser.',
    };
  }
  return {
    label: 'PIX',
    screenTitle: 'ÁREA PIX',
    infoTitle: 'Pagar com PIX é Rápido, Fácil e Seguro',
    infoSubtitle: 'Escaneie o QR Code no app do seu banco ou copie a chave PIX "Copia e Cola" abaixo.',
    primaryButton: 'Já concluí o pagamento',
    confirmTitle: 'Pagamento Concluído?',
    confirmText: 'Você já concluiu o pagamento via PIX no seu banco?\n\nAo confirmar, iremos verificar automaticamente a aprovação junto ao Mercado Pago.',
    confirmButton: 'Sim, Concluí',
    emptyTitle: 'Link indisponível no momento',
    emptySubtitle: 'Toque para simular pagamento em modo demo',
  };
};

const QRCodeScreen = ({ navigation, route }) => {
  const loggedUser = route.params?.user || { id: 1, full_name: 'Demo User', email: 'demo@amp.com' };
  const planType = route.params?.planType || 'mensal';
  const pixUrl = route.params?.pixUrl || '';
  const subscriptionId = route.params?.subscriptionId || null;
  const sandboxFallback = route.params?.sandboxFallback || false;
  const fromCardPayment = route.params?.fromCardPayment || false;
  const paymentType = route.params?.paymentType || (fromCardPayment ? 'credit_card' : 'pix');
  const paymentMeta = _getPaymentMethodMeta(paymentType);

  useEffect(() => {
    if (fromCardPayment && subscriptionId) {
      startPolling();
    }
  }, []);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [loadingConfirm, setLoadingConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const [polling, setPolling] = useState(false);
  const pollTimerRef = useRef(null);
  const pollTimeoutRef = useRef(null);
  const [alertModalVisible, setAlertModalVisible] = useState(false);
  const [alertModalData, setAlertModalData] = useState({
    type: 'success',
    title: '',
    message: '',
    confirmButtonText: 'Ok',
    onConfirm: () => setAlertModalVisible(false),
    onCancel: () => setAlertModalVisible(false),
  });

  const showAlert = (type, title, message, onConfirm) => {
    setAlertModalData({
      type, title, message,
      confirmButtonText: 'Ok',
      onConfirm: onConfirm || (() => setAlertModalVisible(false)),
      onCancel: () => setAlertModalVisible(false),
    });
    setAlertModalVisible(true);
  };

  const clearTimers = () => {
    if (pollTimerRef.current) { clearInterval(pollTimerRef.current); pollTimerRef.current = null; }
    if (pollTimeoutRef.current) { clearTimeout(pollTimeoutRef.current); pollTimeoutRef.current = null; }
  };

  useEffect(() => () => clearTimers(), []);

  const startPolling = () => {
    if (!subscriptionId || polling) return;
    setPolling(true);
    pollTimerRef.current = setInterval(async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/payment/status/${subscriptionId}?sync=true`, { timeout: 10000 });
        const status = (res.data?.subscription?.status || '').toLowerCase();
        const user = res.data?.user || {};
        if (status === 'authorized' || status === 'approved') {
          clearTimers();
          setPolling(false);
          showAlert(
            'success', 'Pagamento Aprovado! 🎉',
            `Seu plano foi ativado com sucesso.\n\nAproveite todos os benefícios Premium do AMP!`,
            () => { setAlertModalVisible(false); navigation.navigate('Home', { user }); }
          );
        }
      } catch (e) {
        console.error('Polling erro:', e?.message);
      }
    }, 3000);
    pollTimeoutRef.current = setTimeout(() => {
      clearTimers();
      setPolling(false);
    }, 180000);
  };

  const handleCopyPix = async () => {
    if (fromCardPayment) {
      setShowPaymentModal(true);
      return;
    }
    if (!pixUrl) {
      setShowPaymentModal(true);
      return;
    }
    try {
      if (Platform.OS === 'web' && navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(pixUrl);
      } else if (Clipboard?.setString) {
        await Clipboard.setString(pixUrl);
      } else {
        throw new Error('Clipboard indisponível');
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
      showAlert(
        'success',
        'Chave PIX copiada! ✅',
        'A chave PIX (copia e cola) foi copiada para a área de transferência.\n\nAbra o app do seu banco, escolha "PIX Copia e Cola" e cole o conteúdo.\n\nApós pagar, toque em "Já concluí o pagamento".'
      );
    } catch (e) {
      console.error('Erro ao copiar PIX:', e);
      showAlert(
        'error',
        'Ops! Não foi possível copiar',
        'Verifique as permissões do aplicativo ou tente copiar manualmente.\n\nVocê também pode tocar em "Já concluí o pagamento" após efetuar a transferência PIX.'
      );
    }
  };

  const handleSharePix = async () => {
    if (!pixUrl) {
      showAlert(
        'info',
        'Link de pagamento não disponível',
        'O link do Mercado Pago não foi gerado. Você pode simular o pagamento para ativar o plano em modo demo.',
        () => setAlertModalVisible(false)
      );
      return;
    }
    try {
      if (Share?.share) {
        await Share.share({
          title: 'PIX Copia e Cola - AMP Premium',
          message: `Pague o AMP Premium via PIX Copia e Cola:\n\n${pixUrl}\n\nDepois toque em "Já concluí o pagamento".`,
        });
      } else {
        showAlert('info', 'Compartilhamento indisponível', 'Use o botão "Copiar Chave PIX" para copiar o código.');
      }
    } catch (e) {}
  };

  const activateFallback = async () => {
    try {
      let respData;
      try {
        const res = await axios.post(`${API_BASE_URL}/payment/activate-fallback/${subscriptionId}`, {}, { timeout: 15000 });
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
        const user = respData.user;
        showAlert(
          'success', 'Pagamento Aprovado! 🎉',
          (respData.status === 'authorized' ? 'Plano ativado em modo demo.\n\n' : 'Plano ativado com sucesso.\n\n') +
          (user.premium_expires_at ? `Expira em: ${String(user.premium_expires_at).slice(0,10).split('-').reverse().join('/')}\n\n` : '') +
          `Aproveite todos os benefícios Premium do AMP!`,
          () => { setAlertModalVisible(false); navigation.navigate('Home', { user }); }
        );
        return;
      }

      if (respData?.ok === false && respData?.status && ['rejected', 'cancelled', 'canceled'].includes(respData.status)) {
        showAlert(
          'error', 'Pagamento Não Aprovado',
          (respData.error || 'O pagamento não foi aprovado pelo Mercado Pago.') +
          '\n\nTente novamente com outro cartão ou outra forma de pagamento.',
          () => setAlertModalVisible(false)
        );
        return;
      }

      try {
        const status = await axios.get(`${API_BASE_URL}/payment/status/${subscriptionId}?sync=true`, { timeout: 10000 });
        const user = status.data?.user || {};
        const sub = status.data?.subscription || {};
        const s = (sub.status || '').toLowerCase();
        if (user.is_premium || s === 'approved' || s === 'authorized') {
          showAlert(
            'success', 'Pagamento Aprovado! 🎉',
            `Plano ativado com sucesso.\n\n${user.premium_expires_at ? `Expira em: ${String(user.premium_expires_at).slice(0,10).split('-').reverse().join('/')}\n\n` : ''}Aproveite todos os benefícios Premium do AMP!`,
            () => { setAlertModalVisible(false); navigation.navigate('Home', { user }); }
          );
          return;
        }
      } catch (e) {
        console.error('Erro ao consultar status após fallback:', e);
      }

      showAlert(
        'info',
        'Pagamento ainda em processamento',
        (respData?.message ||
          'Seu pagamento foi recebido, mas ainda está em processamento no Mercado Pago.\n\n' +
          'PIX costuma ser aprovado em segundos; cartão pode levar até 2 minutos.\n\n' +
          'Toque novamente em "Já concluí o pagamento" daqui a pouco.'),
        () => setAlertModalVisible(false)
      );
    } catch (err) {
      console.error('Fallback erro:', err);
      showAlert('error', 'Ops!', _extractBackendError(err), () => setAlertModalVisible(false));
    }
  };

  const handlePaymentConfirm = async () => {
    setShowPaymentModal(false);
    setLoadingConfirm(true);
    try {
      if ((sandboxFallback || fromCardPayment || !pixUrl) && subscriptionId) {
        await activateFallback();
        return;
      }
      startPolling();
      showAlert(
        'info', 'Aguardando confirmação',
        'Estamos aguardando a confirmação do pagamento pelo Mercado Pago.\n\nPIX costuma ser aprovado em segundos. Você pode acompanhar aqui.',
        () => setAlertModalVisible(false)
      );
    } finally {
      setLoadingConfirm(false);
    }
  };

  const handlePaymentCancel = () => {
    setShowPaymentModal(false);
  };

  return (
    <View style={styles.container}>
      {/* Header Padrão */}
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
            <Text style={styles.screenTitle}>{paymentMeta.screenTitle}</Text>
          </View>
          
          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>{paymentMeta.infoTitle}</Text>
            <Text style={styles.infoSubtitle}>
              {paymentMeta.infoSubtitle}
            </Text>
          </View>

          <View style={styles.qrContainer}>
            {pixUrl && !fromCardPayment ? (
              <View style={styles.qrCodeWrapper}>
                <View style={styles.qrBorder}>
                  <Image
                    source={{
                      uri: `https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(pixUrl)}&margin=8&qzone=4`,
                    }}
                    style={styles.qrCodeImage}
                    resizeMode="contain"
                    onError={(e) => console.error('Erro ao carregar QR Code:', e.nativeEvent.error)}
                  />
                </View>
                <View style={styles.instructionRow}>
                  <MaterialCommunityIcons name="cellphone-information" size={22} color="#333" />
                  <Text style={styles.instructionText}>
                    Abra o app do seu banco → Área PIX → Pagar com QR Code. Aponte a câmera para o código acima.
                  </Text>
                </View>
              </View>
            ) : (
              <TouchableOpacity style={styles.checkoutCard} onPress={() => setShowPaymentModal(true)} activeOpacity={0.85}>
                <MaterialCommunityIcons name={fromCardPayment ? 'credit-card-check-outline' : 'qrcode-scan'} size={52} color="#999" />
                <Text style={[styles.checkoutCardTitle, { color: '#666' }]}>{paymentMeta.emptyTitle}</Text>
                <Text style={styles.checkoutCardSub}>{paymentMeta.emptySubtitle}</Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={[styles.copyBtn, copied && { backgroundColor: '#28A745' }]}
            onPress={handleCopyPix}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons
              name={fromCardPayment ? 'card-search-outline' : copied ? 'check-bold' : 'content-copy'}
              size={22}
              color="#FFFFFF"
              style={{ marginRight: 10 }}
            />
            <Text style={styles.copyBtnText}>
              {fromCardPayment
                ? paymentMeta.primaryButton
                : pixUrl
                  ? (copied ? 'Chave PIX copiada!' : 'Copiar Chave PIX (Copia e Cola)')
                  : 'Simular pagamento (demo)'}
            </Text>
          </TouchableOpacity>

          {pixUrl && !fromCardPayment ? (
            <View style={styles.pixCodeBox}>
              <Text style={styles.pixCodeLabel}>Código PIX Copia e Cola:</Text>
              <Text style={styles.pixCodeText} numberOfLines={5}>
                {pixUrl}
              </Text>
              <TouchableOpacity
                style={styles.shareBtn}
                activeOpacity={0.8}
                onPress={handleSharePix}
              >
                <Ionicons name="share-social-outline" size={18} color="#2C2C2C" style={{ marginRight: 8 }} />
                <Text style={styles.shareBtnText}>Compartilhar / Enviar por WhatsApp</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <TouchableOpacity
            style={[styles.doneBtn, loadingConfirm && { opacity: 0.6 }]}
            onPress={() => setShowPaymentModal(true)}
            disabled={loadingConfirm}
            activeOpacity={0.85}
          >
            {loadingConfirm ? (
              <>
                <ActivityIndicator size="small" color="#FFF" style={{ marginRight: 10 }} />
                <Text style={styles.doneBtnText}>Processando...</Text>
              </>
            ) : (
              <>
                <MaterialCommunityIcons name="check-circle-outline" size={22} color="#FFFFFF" style={{ marginRight: 10 }} />
                <Text style={styles.doneBtnText}>{paymentMeta.primaryButton}</Text>
              </>
            )}
          </TouchableOpacity>

          {polling && (
            <View style={styles.pollingRow}>
              <ActivityIndicator size="small" color="#FFCF00" />
              <Text style={styles.pollingText}>Aguardando confirmação do pagamento...</Text>
            </View>
          )}

          <View style={styles.footerSpace} />
        </ScrollView>
      </View>

      {/* Modal de confirmação de pagamento */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={showPaymentModal}
        onRequestClose={() => setShowPaymentModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>{paymentMeta.confirmTitle}</Text>
            <Text style={styles.modalText}>
              {fromCardPayment
                ? paymentMeta.confirmText
                : pixUrl
                  ? paymentMeta.confirmText
                  : 'Modo demo ativo. Simular pagamento e ativar Premium?'}
            </Text>
            <View style={styles.modalButtons}>
              <TouchableOpacity style={[styles.modalButton, styles.cancelButton]} onPress={handlePaymentCancel}>
                <Text style={styles.cancelButtonText}>Ainda Não</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalButton, styles.confirmButton]} onPress={handlePaymentConfirm}>
                <Text style={styles.confirmButtonText}>{fromCardPayment || pixUrl ? paymentMeta.confirmButton : 'Sim, Concluí'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Floating Action Button */}
      <TouchableOpacity style={styles.fab}>
        <View style={styles.fabInner}>
          <MaterialCommunityIcons name="steering" size={24} color="#FFCF00" />
        </View>
      </TouchableOpacity>

      <AMPAlertModal
        visible={alertModalVisible}
        type={alertModalData.type}
        title={alertModalData.title}
        message={alertModalData.message}
        confirmButtonText={alertModalData.confirmButtonText}
        onConfirm={alertModalData.onConfirm}
        onCancel={alertModalData.onCancel}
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
      default: {
        flex: 1,
      }
    })
  },
  mainContent: { flex: 1 },
  scrollView: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 40,
    alignItems: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    position: 'relative',
    width: '100%',
    marginBottom: 24,
  },
  backButton: { position: 'absolute', left: 0 },
  screenTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#000000',
    textAlign: 'center',
  },
  infoBox: {
    width: '100%',
    marginBottom: 22,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#333',
    textAlign: 'center',
    marginBottom: 8,
  },
  infoSubtitle: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginBottom: 4,
    lineHeight: 20,
  },
  qrContainer: {
    backgroundColor: '#fff',
    padding: 24,
    borderRadius: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 5,
    marginBottom: 22,
    borderWidth: 2,
    borderColor: '#FFCF00',
    alignItems: 'center',
    width: '100%',
    maxWidth: 420,
  },
  qrCodeWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  qrBorder: {
    borderWidth: 2,
    borderColor: '#EEE',
    borderRadius: 10,
    padding: 10,
    backgroundColor: '#FFF',
    marginBottom: 14,
  },
  qrCodeImage: {
    width: 260,
    height: 260,
    backgroundColor: '#FFFFFF',
    borderRadius: 4,
  },
  instructionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 6,
    marginTop: 4,
  },
  instructionText: {
    marginLeft: 10,
    flex: 1,
    fontSize: 13,
    color: '#444',
    lineHeight: 19,
  },
  checkoutCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
    width: '100%',
  },
  checkoutCardTitle: {
    marginTop: 8,
    fontSize: 16,
    fontWeight: '900',
    color: '#2C2C2C',
    textAlign: 'center',
  },
  checkoutCardSub: {
    marginTop: 6,
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
    lineHeight: 17,
  },
  copyBtn: {
    backgroundColor: '#000',
    borderRadius: 14,
    width: '94%',
    maxWidth: 420,
    height: 56,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
  },
  copyBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  pixCodeBox: {
    width: '94%',
    maxWidth: 420,
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: '#EDEDED',
    borderRadius: 12,
    padding: 14,
    marginBottom: 18,
  },
  pixCodeLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#555',
    marginBottom: 6,
  },
  pixCodeText: {
    fontSize: 12,
    color: '#222',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    lineHeight: 18,
    letterSpacing: 0.2,
  },
  shareBtn: {
    marginTop: 12,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  shareBtnText: {
    color: '#2C2C2C',
    fontSize: 13,
    fontWeight: '700',
  },
  doneBtn: {
    backgroundColor: '#2C2C2C',
    borderRadius: 14,
    width: '94%',
    maxWidth: 420,
    height: 56,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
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
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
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
    width: 40, height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#FFCF00',
    justifyContent: 'center',
    alignItems: 'center',
  },
  footerSpace: { height: 20 },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  modalContent: {
    width: '88%',
    backgroundColor: 'white',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#000',
    marginBottom: 12,
    textAlign: 'center',
  },
  modalText: {
    fontSize: 15,
    color: '#666',
    marginBottom: 24,
    textAlign: 'center',
    lineHeight: 22,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
  },
  modalButton: {
    flex: 1,
    height: 50,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 5,
  },
  cancelButton: { backgroundColor: '#EAEAEA' },
  confirmButton: { backgroundColor: '#FFCF00' },
  cancelButtonText: { fontSize: 15, fontWeight: '600', color: '#333' },
  confirmButtonText: { fontSize: 15, fontWeight: '700', color: '#2C2C2C' },
});

export default QRCodeScreen;
