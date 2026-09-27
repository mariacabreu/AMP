import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, Platform,
  TextInput, ActivityIndicator, Animated, Modal, Clipboard, Share
} from 'react-native';
import { MaterialCommunityIcons, Ionicons, FontAwesome5 } from '@expo/vector-icons';
import Header from '../../components/Header/Header';
import BottomNav from '../../components/NavBar/BottomNav';
import AMPAlertModal from '../../components/Common/AMPAlertModal';
import axios from 'axios';
import API_BASE_URL from '../../api';
import MercadoPagoTokenizer from './MercadoPagoTokenizer';
import { getPlanPrice } from '../../utils/planLimits';

const PLAN_LABEL = {
  mensal: 'Mensal',
  trimestral: 'Trimestral',
  anual: 'Anual',
};

const formatCardNumber = (text) => {
  const cleaned = text.replace(/\D/g, '');
  const grouped = cleaned.match(/.{1,4}/g);
  return grouped ? grouped.join(' ') : cleaned;
};

const formatExpiry = (text) => {
  const cleaned = text.replace(/\D/g, '');
  if (cleaned.length >= 2) {
    return `${cleaned.slice(0, 2)}/${cleaned.slice(2, 4)}`;
  }
  return cleaned;
};

const formatCPF = (text) => {
  const cleaned = text.replace(/\D/g, '');
  if (cleaned.length >= 9) {
    return `${cleaned.slice(0, 3)}.${cleaned.slice(3, 6)}.${cleaned.slice(6, 9)}-${cleaned.slice(9, 11)}`;
  } else if (cleaned.length >= 6) {
    return `${cleaned.slice(0, 3)}.${cleaned.slice(3, 6)}.${cleaned.slice(6, 9)}`;
  } else if (cleaned.length >= 3) {
    return `${cleaned.slice(0, 3)}.${cleaned.slice(3, 6)}`;
  }
  return cleaned;
};

const formatCEP = (text) => {
  const cleaned = text.replace(/\D/g, '');
  if (cleaned.length >= 5) {
    return `${cleaned.slice(0, 5)}-${cleaned.slice(5, 8)}`;
  }
  return cleaned;
};

const getCardBrand = (cardNumber) => {
  const num = cardNumber.replace(/\D/g, '');
  if (/^4/.test(num)) return 'visa';
  if (/^5[1-5]/.test(num) || /^2[2-7]/.test(num)) return 'mastercard';
  if (/^3[47]/.test(num)) return 'amex';
  if (/^3(?:0[0-5]|[68])/.test(num)) return 'diners';
  if (/^6(?:011|5)/.test(num)) return 'discover';
  if (/^9/.test(num)) return 'elo';
  return null;
};

const getCardColors = (brand) => {
  switch (brand) {
    case 'visa': return { start: '#1A1F71', end: '#1A1F71' };
    case 'mastercard': return { start: '#EB001B', end: '#F79E1B' };
    case 'amex': return { start: '#2557D6', end: '#183BC1' };
    case 'elo': return { start: '#00AEEF', end: '#50B848' };
    default: return { start: '#2C2C2C', end: '#3D3D3D' };
  }
};

const _isNotificationUrlError = (error) => {
  const status = error?.response?.status;
  const resp = error?.response?.data || {};
  const combined = [
    resp?.error,
    resp?.error_hint,
    resp?.error_detail,
    resp?.error_code,
    resp?.message,
    error?.message,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (resp?.notification_url_warning) return true;
  const keywords = [
    'notification_url', 'notificaction_url', 'notificationurl', 'notifcation',
    'url de notificação', 'url de notificacao', 'webhook local',
    'ngrok', 'https público', '2005', 'exige https', 'exige uma url pública',
    'url pública com https',
  ];
  return keywords.some((k) => combined.includes(k));
};

const _extractBackendError = (error) => {
  const status = error?.response?.status;
  const resp = error?.response?.data || {};
  const respMsg = resp?.error || resp?.message || '';
  const respHint = resp?.error_hint || '';
  const rawError = resp?.raw_error || error?.message || '';
  const fieldErrors = Array.isArray(resp?.field_errors) ? resp.field_errors : [];
  const warnings = Array.isArray(resp?.warnings) ? resp.warnings : [];
  const requiredSummary = resp?.required_fields_summary || '';
  const allCauses = Array.isArray(resp?.error_all_causes) ? resp.error_all_causes : [];
  const errorType = resp?.error_type || '';

  const typeLabel = {
    card_error: 'ERRO DE CARTÃO',
    field_error: 'DADOS INVÁLIDOS NO FORMULÁRIO',
    notification_error: 'AVISO DE URL DE WEBHOOK',
  }[errorType] || '';

  const _buildHintBlock = (hintText) => {
    if (!hintText) return '';
    const lower = hintText.trimStart().slice(0, 30).toLowerCase();
    if (lower.startsWith('sobre') || lower.startsWith('como proceder') || lower.startsWith('dica')) {
      return '\n---\n' + hintText;
    }
    return '\n---\nDica: ' + hintText;
  };

  if (status === 400 && Array.isArray(fieldErrors) && fieldErrors.length) {
    const first = fieldErrors[0] || {};
    const fieldName = first.field ? `Campo: ${first.field.toUpperCase()}` : '';
    const listTop = fieldErrors.slice(0, 8).map(
      (e, i) => `  ${i + 1}. ${e.message}${e.field ? ` [${e.field}]` : ''}`
    ).join('\n');
    return (
      `Há dados faltando ou inválidos no formulário.\n\n` +
      `${first.message}\n${fieldName ? fieldName + '\n' : ''}\n` +
      `Problemas encontrados:\n${listTop}` +
      _buildHintBlock('Preencha todos os campos obrigatórios marcados com * e verifique os dados digitados.') +
      (requiredSummary ? `\n\n---\n${requiredSummary}` : '')
    );
  }

  if (_isNotificationUrlError(error)) {
    return (
      'Pagamento enviado ao Mercado Pago!\n\n' +
      'Aviso: a URL de webhook local não é válida para o Mercado Pago (exige HTTPS público),\n' +
      'mas isso NÃO impede o pagamento.\n\n' +
      'Seu plano será ativado assim que o pagamento for confirmado.\n' +
      'Toque em "Já concluí o pagamento" para consultar o status agora.\n\n' +
      '---\nPara ter webhook em tempo real, use ngrok.com para expor seu backend em HTTPS público.'
    );
  }

  if (status === 402 || (status && status >= 400 && status < 500)) {
    const pieces = [];
    if (typeLabel) pieces.push(`⚠️  ${typeLabel} ⚠️\n`);
    if (respMsg) pieces.push(respMsg);

    if (allCauses.length) {
      const uniqCauses = allCauses
        .map((c) => String(c).trim())
        .filter((c, i, arr) => c && arr.indexOf(c) === i)
        .filter((c) => respMsg ? c.toLowerCase() !== respMsg.toLowerCase() : true);
      if (uniqCauses.length) {
        pieces.push(
          '\n---\nMotivo(s) exato(s) do Mercado Pago:\n' +
          uniqCauses.slice(0, 6).map((c, i) => `  ${i + 1}. ${c}`).join('\n')
        );
      }
    }

    const hintBlock = _buildHintBlock(respHint);
    if (hintBlock) pieces.push(hintBlock);

    if (warnings.length) {
      pieces.push(
        '\n---\nAvisos adicionais:\n' +
        warnings.map((w) => `  • ${w.message}`).join('\n')
      );
    }
    if (requiredSummary) {
      pieces.push('\n---\n' + requiredSummary);
    }
    return pieces.join('\n') || 'Não foi possível concluir o pagamento. Tente novamente.';
  }

  if (status === 500) {
    const pieces = [respMsg || 'Erro interno no servidor.'].filter(Boolean);
    if (allCauses.length) {
      pieces.push(
        '\n---\nDetalhes do servidor:\n' +
        allCauses.slice(0, 4).map((c, i) => `  ${i + 1}. ${c}`).join('\n')
      );
    }
    const hintBlock = _buildHintBlock(respHint);
    if (hintBlock) pieces.push(hintBlock);
    if (rawError && rawError !== respMsg) pieces.push(`\nDetalhe técnico: ${rawError}`);
    return pieces.join('\n');
  }

  if (status === 404 || error?.code === 'ERR_NETWORK' || error?.code === 'ECONNABORTED' ||
      (rawError && (rawError.includes('Network Error') || rawError.includes('timeout') || rawError.includes('refused')))) {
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

  return respMsg || rawError || 'Verifique sua conexão e tente novamente.';
};

const CardPaymentScreen = ({ navigation, route, title }) => {
  const loggedUser = route.params?.user || { id: 1, full_name: 'Demo User', email: 'demo@amp.com' };
  const planType = route.params?.planType || 'mensal';
  const paymentType = /debito|d[eé]bito|debit/i.test(title || '') ? 'debit_card' : 'credit_card';
  const priceInfo = getPlanPrice(planType);

  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [fullName, setFullName] = useState('');
  const [cpf, setCpf] = useState('');
  const [installments, setInstallments] = useState(1);
  const [installmentOptions, setInstallmentOptions] = useState([{ installments: 1, recommended_message: 'À vista' }]);
  const [showInstallmentPicker, setShowInstallmentPicker] = useState(false);

  const [cep, setCep] = useState('');
  const [rua, setRua] = useState('');
  const [numero, setNumero] = useState('');
  const [bairro, setBairro] = useState('');
  const [cidade, setCidade] = useState('');
  const [uf, setUf] = useState('');

  const [isFlipped, setIsFlipped] = useState(false);
  const flipAnim = useRef(new Animated.Value(0)).current;
  const flipCard = () => {
    Animated.spring(flipAnim, {
      toValue: isFlipped ? 0 : 1,
      friction: 8,
      tension: 10,
      useNativeDriver: true,
    }).start();
    setIsFlipped(!isFlipped);
  };

  const [submitting, setSubmitting] = useState(false);
  const [tokenizing, setTokenizing] = useState(false);
  const [mpPublicKey, setMpPublicKey] = useState('');
  const mpApiRef = useRef(null);
  const [mpReady, setMpReady] = useState(false);

  const cardBrand = getCardBrand(cardNumber);
  const cardColors = getCardColors(cardBrand);
  const bin = cardNumber.replace(/\s/g, '').slice(0, 6);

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
      type, title, message,
      confirmButtonText: 'Ok',
      onConfirm: onConfirm || (() => setAlertModalVisible(false)),
    });
    setAlertModalVisible(true);
  };

  useEffect(() => {
    (async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/payment/public-key`, { timeout: 10000 });
        setMpPublicKey(res.data?.public_key || '');
      } catch (e) {
        console.warn('Não foi possível buscar MP public-key do backend. Usando vazio.', e?.message);
      }
    })();
  }, []);

  useEffect(() => {
    if (!mpReady || !mpApiRef.current || !bin || bin.length < 6) return;
    mpApiRef.current.getInstallments(priceInfo.numeric, bin, paymentType);
  }, [bin, mpReady, paymentType, priceInfo.numeric]);

  const handleTokenizerReady = (api) => {
    mpApiRef.current = api;
  };

  const handleTokenizerResult = async (msg) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'init') {
      setMpReady(!!msg.ok);
    } else if (msg.type === 'getInstallments' && msg.ok) {
      try {
        const list = (Array.isArray(msg.data) ? msg.data : []);
        const payerCosts = (
          list[0]?.payer_costs ||
          list[0]?.processing_mode_apply_payer_costs_payer_costs ||
          []
        );
        if (Array.isArray(payerCosts) && payerCosts.length) {
          setInstallmentOptions(payerCosts);
          if (!payerCosts.find(p => p.installments === installments)) {
            setInstallments(1);
          }
        }
      } catch (e) {}
    } else if (msg.type === 'createCardToken') {
      setTokenizing(false);
      if (msg.ok && msg.token) {
        await _finishPaymentWithToken({
          token: msg.token,
          payment_method_id: msg.payment_method_id || null,
          issuer_id: msg.issuer_id || null,
        });
      } else {
        const userMsg =
          (msg.error && typeof msg.error === 'string'
            ? msg.error
            : 'Não foi possível validar o cartão. Verifique os dados e tente novamente.');
        showAlert(
          'error',
          'Dados do cartão inválidos',
          userMsg,
          () => setAlertModalVisible(false)
        );
      }
    }
  };

  const _copyToClipboard = async (txt, labelMsg = 'Copiado!') => {
    if (!txt) return;
    try {
      if (Platform.OS === 'web' && navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(txt);
      } else if (Clipboard?.setString) {
        await Clipboard.setString(txt);
      }
      showAlert('success', labelMsg, `Conteúdo copiado para a área de transferência.`);
    } catch (e) {}
  };

  const handlePaymentConfirm = async () => {
    const cleanNum = cardNumber.replace(/\s/g, '');
    const requiredFields = [
      { key: cleanNum, label: 'Número do cartão', min: 13 },
      { key: expiry, label: 'Validade', min: 5 },
      { key: cvv, label: 'CVV', min: 3 },
      { key: fullName.trim(), label: 'Nome do titular', min: 2 },
      { key: cpf.replace(/\D/g, ''), label: 'CPF', min: 11 },
    ];
    const missing = requiredFields.find(f => (f.key || '').length < f.min);
    if (missing) {
      showAlert('info', 'Preencha todos os dados',
        `Por favor, preencha o campo ${missing.label} corretamente para prosseguir.`);
      return;
    }

    if (!mpReady) {
      setSubmitting(true);
      try {
        const body = {
          user_id: loggedUser?.id,
          plan_type: planType,
          payment_type: paymentType,
          token: 'FALLBACK_NO_MP_READY',
          installments,
          full_name: fullName,
          email: loggedUser?.email,
          doc_type: 'CPF',
          doc_number: cpf,
          cep, rua, numero, bairro, cidade, estado: uf,
        };
        let data;
        try {
          const res = await axios.post(`${API_BASE_URL}/payment/process-card`, body, { timeout: 40000 });
          data = res.data || {};
        } catch (err) {
          const errResp = err?.response?.data || {};
          if (err?.response?.status === 202 || errResp?.notification_url_warning ||
              errResp?.ok === true || _isNotificationUrlError(err)) {
            data = errResp;
          } else {
            throw err;
          }
        }

        if (data.ok) {
          const subId = data.subscription_id;
          const isPendingOnly = (data.status === 'pending' || data.status === 'in_process' ||
                                 data.notification_url_warning || data.payment_accepted) &&
                                !(data.user || {}).is_premium;

          if (subId && (data.notification_url_warning || isPendingOnly)) {
            setAlertModalData({
              type: 'info',
              title: data.notification_url_warning ? 'Pagamento Enviado' : 'Pagamento em processamento',
              message: (
                data.message ||
                'Seu pagamento foi recebido e está sendo processado.\n\n' +
                'Assim que aprovado, seu Premium será ativado automaticamente.\n\n' +
                'Você pode tocar em "Já concluí o pagamento" abaixo para consultar o status agora.'
              ),
              confirmButtonText: 'Ir para Já concluí',
              onConfirm: () => {
                setAlertModalVisible(false);
                navigation.navigate('QRCode', {
                  user: loggedUser,
                  planType,
                  pixUrl: '',
                  subscriptionId: subId,
                  sandboxFallback: !!data.sandbox_fallback,
                  fromCardPayment: true,
                });
              },
            });
            setAlertModalVisible(true);
            return;
          }

          const u = data.user || {};
          if (u.is_premium) {
            showAlert(
              'success',
              data.sandbox_fallback ? 'Pagamento Simulado (Demo)' : 'Pagamento Aprovado! 🎉',
              `Plano ${PLAN_LABEL[planType] || planType} ativado com sucesso.\n` +
              (u.premium_expires_at ? `Expira em: ${u.premium_expires_at.slice(0,10).split('-').reverse().join('/')}\n\n` : '') +
              (data.sandbox_fallback ? `Modo demo: Mercado Pago não configurado.\n` : '') +
              `Aproveite todos os benefícios Premium!`,
              () => { setAlertModalVisible(false); navigation.navigate('Home', { user: u }); }
            );
          } else {
            showAlert('info', 'Pagamento em processamento',
              `Seu pagamento foi recebido e está sendo processado.\nAssim que aprovado, seu Premium será ativado automaticamente.`);
          }
        } else {
          showAlert('error', 'Pagamento Recusado', data.error || 'Não foi possível concluir o pagamento. Tente novamente.');
        }
      } catch (err) {
        console.error('Erro ativação fallback:', err);
        const isNotif = _isNotificationUrlError(err);
        const subId = err?.response?.data?.subscription_id;
        if (isNotif && subId) {
          setAlertModalData({
            type: 'info',
            title: 'Pagamento Enviado ao Mercado Pago',
            message: _extractBackendError(err),
            confirmButtonText: 'Já concluí o pagamento',
            onConfirm: () => {
              setAlertModalVisible(false);
              navigation.navigate('QRCode', {
                user: loggedUser,
                planType,
                pixUrl: '',
                subscriptionId: subId,
                sandboxFallback: false,
                fromCardPayment: true,
              });
            },
          });
          setAlertModalVisible(true);
        } else {
          showAlert('error', 'Ops! Algo deu errado', _extractBackendError(err));
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const [month, year] = expiry.split('/');
    let expYear = year && year.length === 2 ? `20${year}` : year;

    setTokenizing(true);
    setSubmitting(true);
    try {
      if (!mpApiRef.current) {
        throw new Error('Mercado Pago tokenizer não inicializado.');
      }
      mpApiRef.current.createCardToken({
        cardNumber: cleanNum,
        expirationMonth: month,
        expirationYear: expYear,
        cardholderName: fullName.trim().toUpperCase(),
        securityCode: cvv,
        identificationType: 'CPF',
        identificationNumber: cpf.replace(/\D/g, ''),
      });
    } catch (e) {
      setTokenizing(false);
      setSubmitting(false);
      showAlert('error', 'Erro ao processar cartão',
        'Não foi possível validar o cartão agora. Tente novamente ou use outra forma de pagamento.');
    }
  };

  const _finishPaymentWithToken = async ({ token, payment_method_id, issuer_id }) => {
    setSubmitting(true);
    try {
      const body = {
        user_id: loggedUser?.id,
        plan_type: planType,
        payment_type: paymentType,
        token,
        installments,
        payment_method_id: payment_method_id || '',
        issuer_id: issuer_id || '',
        full_name: fullName,
        email: loggedUser?.email,
        doc_type: 'CPF',
        doc_number: cpf,
        cep, rua, numero, bairro, cidade, estado: uf,
      };

      let data;
      try {
        const res = await axios.post(`${API_BASE_URL}/payment/process-card`, body, { timeout: 40000 });
        data = res.data || {};
      } catch (err) {
        const errResp = err?.response?.data || {};
        if (err?.response?.status === 202 || errResp?.notification_url_warning ||
            errResp?.ok === true || _isNotificationUrlError(err)) {
          data = errResp;
        } else {
          throw err;
        }
      }

      if (data.ok) {
        const subId = data.subscription_id;
        const u = data.user || {};
        const isPending = (data.status === 'pending' || data.status === 'in_process' ||
                           data.notification_url_warning || data.payment_accepted);

        if (subId && isPending && !u.is_premium) {
          setAlertModalData({
            type: 'info',
            title: data.notification_url_warning ? 'Pagamento Enviado' : 'Pagamento em processamento',
            message: (
              data.message ||
              'Seu pagamento foi recebido pelo Mercado Pago e está sendo processado.\n\n' +
              'Assim que aprovado, seu Premium será ativado automaticamente.\n\n' +
              'Toque abaixo para consultar o status manualmente ("Já concluí o pagamento").'
            ),
            confirmButtonText: 'Já concluí o pagamento',
            onConfirm: () => {
              setAlertModalVisible(false);
              navigation.navigate('QRCode', {
                user: loggedUser,
                planType,
                pixUrl: '',
                subscriptionId: subId,
                sandboxFallback: !!data.sandbox_fallback,
                fromCardPayment: true,
              });
            },
          });
          setAlertModalVisible(true);
          return;
        }

        if (data.status === 'pending' || data.status === 'in_process') {
          showAlert('info', 'Pagamento em processamento',
            `Seu pagamento está sendo processado pelo Mercado Pago.\n\nAssim que aprovado, seu Premium será ativado automaticamente.`);
        } else if (u.is_premium) {
          showAlert(
            'success',
            data.sandbox_fallback ? 'Pagamento Simulado (Demo)' : 'Pagamento Aprovado! 🎉',
            `Plano ${PLAN_LABEL[planType] || planType} ativado com sucesso.\n` +
            (u.premium_expires_at ? `Expira em: ${u.premium_expires_at.slice(0,10).split('-').reverse().join('/')}\n\n` : '') +
            `Aproveite todos os benefícios Premium!`,
            () => { setAlertModalVisible(false); navigation.navigate('Home', { user: u }); }
          );
        } else {
          showAlert('info', 'Pagamento em análise',
            `Recebemos seu pagamento.\nAssim que o status for aprovado pelo Mercado Pago, o Premium será ativado.`);
        }
      } else {
        showAlert('error', 'Pagamento Recusado',
          data.error || 'O Mercado Pago recusou o pagamento. Verifique os dados do cartão, limite disponível ou tente outra forma de pagamento.');
      }
    } catch (err) {
      console.error('Erro ao finalizar pagamento com token:', err);
      const isNotif = _isNotificationUrlError(err);
      const subId = err?.response?.data?.subscription_id;
      if (isNotif && subId) {
        setAlertModalData({
          type: 'info',
          title: 'Pagamento Enviado ao Mercado Pago',
          message: _extractBackendError(err),
          confirmButtonText: 'Já concluí o pagamento',
          onConfirm: () => {
            setAlertModalVisible(false);
            navigation.navigate('QRCode', {
              user: loggedUser,
              planType,
              pixUrl: '',
              subscriptionId: subId,
              sandboxFallback: false,
              fromCardPayment: true,
            });
          },
        });
        setAlertModalVisible(true);
      } else {
        showAlert('error', 'Ops! Algo deu errado', _extractBackendError(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <MercadoPagoTokenizer
        publicKey={mpPublicKey}
        siteId="MLB"
        onReady={handleTokenizerReady}
        onResult={handleTokenizerResult}
      />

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
            <Text style={styles.screenTitle}>{title}</Text>
          </View>

          <View style={styles.planSummaryCard}>
            <View style={styles.planSummaryRow}>
              <MaterialCommunityIcons name="crown" size={22} color="#FFCF00" />
              <View style={{ marginLeft: 10, flex: 1 }}>
                <Text style={styles.planSummaryTitle}>
                  Plano {PLAN_LABEL[planType] || planType} - AMP Premium
                </Text>
                <Text style={styles.planSummaryDesc}>
                  {paymentType === 'debit_card' ? 'Pagamento no débito online.' : 'Pagamento recorrente. Cancele quando quiser.'}
                </Text>
              </View>
            </View>
            <View style={styles.priceSeparator} />
            <View style={styles.planSummaryTotalRow}>
              <Text style={styles.totalLabel}>Total</Text>
              <View style={{ alignItems: 'flex-end' }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                  <Text style={styles.currencySymbol}>R$</Text>
                  <Text style={styles.priceValue}>{priceInfo.display}</Text>
                </View>
              </View>
            </View>
          </View>

          <View style={styles.cardVisual}>
            <Animated.View
              style={[
                styles.cardSide,
                {
                  transform: [
                    {
                      rotateY: flipAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', '180deg']
                      })
                    }
                  ],
                  opacity: flipAnim.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange: [1, 0, 0]
                  })
                }
              ]}
            >
              <View style={[
                styles.cardBackground,
                {
                  ...Platform.select({
                    web: {
                      background: `linear-gradient(135deg, ${cardColors.start}, ${cardColors.end})`
                    },
                    default: {
                      backgroundColor: cardColors.start
                    }
                  })
                }
              ]}>
                <View style={styles.cardTopRow}>
                  <View style={styles.chipContainer}><View style={styles.chip} /></View>
                  <View style={styles.cardBrandContainer}>
                    {cardBrand && (
                      <FontAwesome5
                        name={cardBrand === 'elo' ? 'credit-card' : `cc-${cardBrand}`}
                        size={34}
                        color="#FFFFFF"
                      />
                    )}
                  </View>
                </View>
                <View style={styles.cardNumberContainer}>
                  <Text style={styles.cardNumberDisplay}>
                    {cardNumber || '**** **** **** ****'}
                  </Text>
                </View>
                <View style={styles.cardBottomRow}>
                  <View>
                    <Text style={styles.cardLabel}>NOME DO TITULAR</Text>
                    <Text style={styles.cardValueDisplay}>
                      {fullName || 'NOME AQUI'}
                    </Text>
                  </View>
                  <View style={styles.expiryContainer}>
                    <Text style={styles.cardLabel}>VALIDADE</Text>
                    <Text style={styles.cardValueDisplay}>
                      {expiry || 'MM/AA'}
                    </Text>
                  </View>
                </View>
              </View>
            </Animated.View>

            <Animated.View
              style={[
                styles.cardSide,
                styles.cardBack,
                {
                  transform: [
                    {
                      rotateY: flipAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['180deg', '360deg']
                      })
                    }
                  ],
                  opacity: flipAnim.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange: [0, 0, 1]
                  })
                }
              ]}
            >
              <View style={[
                styles.cardBackground,
                {
                  ...Platform.select({
                    web: {
                      background: `linear-gradient(135deg, ${cardColors.start}, ${cardColors.end})`
                    },
                    default: {
                      backgroundColor: cardColors.start
                    }
                  })
                }
              ]}>
                <View style={styles.magneticStripe} />
                <View style={styles.cvvArea}>
                  <Text style={styles.cvvLabel}>CVV</Text>
                  <Text style={styles.cvvValue}>{cvv || '•••'}</Text>
                </View>
              </View>
            </Animated.View>
          </View>

          <View style={styles.form}>
            <Text style={styles.sectionHeader}>Dados do Cartão</Text>

            <Text style={styles.inputLabel}>Nº do Cartão</Text>
            <TextInput
              style={styles.input}
              placeholder="0000 0000 0000 0000"
              value={cardNumber}
              onChangeText={(text) => setCardNumber(formatCardNumber(text))}
              keyboardType="numeric"
              maxLength={19}
              onFocus={() => isFlipped && flipCard()}
            />

            <View style={styles.row}>
              <View style={[styles.inputGroup, { flex: 1, marginRight: 10 }]}>
                <Text style={styles.inputLabel}>Vencimento</Text>
                <TextInput
                  style={styles.input}
                  placeholder="MM/AA"
                  value={expiry}
                  onChangeText={(text) => setExpiry(formatExpiry(text))}
                  keyboardType="numeric"
                  maxLength={5}
                  onFocus={() => isFlipped && flipCard()}
                />
              </View>
              <View style={[styles.inputGroup, { flex: 1 }]}>
                <Text style={styles.inputLabel}>CVV</Text>
                <View style={styles.cvvContainer}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    placeholder="123"
                    value={cvv}
                    onChangeText={(text) => setCvv(text.replace(/[^0-9]/g, ''))}
                    keyboardType="numeric"
                    secureTextEntry
                    maxLength={4}
                    onFocus={() => !isFlipped && flipCard()}
                  />
                </View>
              </View>
            </View>

            <Text style={styles.inputLabel}>Nome Completo (igual ao cartão)</Text>
            <TextInput
              style={styles.input}
              placeholder="Como está impresso no cartão"
              value={fullName}
              onChangeText={setFullName}
              autoCapitalize="characters"
              onFocus={() => isFlipped && flipCard()}
            />

            <Text style={styles.inputLabel}>CPF do titular</Text>
            <TextInput
              style={styles.input}
              placeholder="000.000.000-00"
              value={cpf}
              onChangeText={(text) => setCpf(formatCPF(text))}
              keyboardType="numeric"
              maxLength={14}
              onFocus={() => isFlipped && flipCard()}
            />

            {paymentType === 'credit_card' && (
              <>
                <Text style={[styles.inputLabel, { marginTop: 20 }]}>Parcelamento</Text>
                <TouchableOpacity
                  style={styles.pickerButton}
                  activeOpacity={0.8}
                  onPress={() => setShowInstallmentPicker(true)}
                >
                  <Text style={styles.pickerButtonText}>
                    {(installmentOptions.find(p => p.installments === installments)?.recommended_message) ||
                     `Em ${installments}x`}
                  </Text>
                  <MaterialCommunityIcons name="chevron-down" size={22} color="#222" />
                </TouchableOpacity>
              </>
            )}

            <Text style={[styles.sectionHeader, { marginTop: 18 }]}>
              Endereço do Titular <Text style={{ color: '#C00' }}>*</Text>
            </Text>

            <View style={styles.row}>
              <View style={[styles.inputGroup, { flex: 0.45, marginRight: 10 }]}>
                <Text style={styles.inputLabel}>CEP</Text>
                <TextInput
                  style={styles.input}
                  placeholder="00000-000"
                  value={cep}
                  onChangeText={(t) => setCep(formatCEP(t))}
                  keyboardType="numeric"
                  maxLength={9}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>UF</Text>
                <TextInput
                  style={styles.input}
                  placeholder="SP"
                  value={uf}
                  onChangeText={(t) => setUf(t.toUpperCase().slice(0, 2))}
                  autoCapitalize="characters"
                  maxLength={2}
                />
              </View>
            </View>

            <View style={styles.row}>
              <View style={[styles.inputGroup, { flex: 1, marginRight: 10 }]}>
                <Text style={styles.inputLabel}>Rua / Logradouro</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Av. Paulista"
                  value={rua}
                  onChangeText={setRua}
                />
              </View>
              <View style={{ width: 90 }}>
                <Text style={styles.inputLabel}>Número</Text>
                <TextInput
                  style={styles.input}
                  placeholder="123"
                  value={numero}
                  onChangeText={setNumero}
                  keyboardType="default"
                />
              </View>
            </View>

            <View style={styles.row}>
              <View style={[styles.inputGroup, { flex: 1, marginRight: 10 }]}>
                <Text style={styles.inputLabel}>Bairro</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Bela Vista"
                  value={bairro}
                  onChangeText={setBairro}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Cidade</Text>
                <TextInput
                  style={styles.input}
                  placeholder="São Paulo"
                  value={cidade}
                  onChangeText={setCidade}
                />
              </View>
            </View>

            <View style={styles.helpRow}>
              <MaterialCommunityIcons name="shield-check" size={16} color="#28A745" />
              <Text style={styles.helpText}>
                Nenhum dado do seu cartão é enviado para os servidores do AMP.
                A validação ocorre diretamente com o Mercado Pago via tokenização segura (PCI-DSS).
              </Text>
            </View>

            <TouchableOpacity
              style={[styles.finalBtn, submitting && { opacity: 0.6 }]}
              onPress={handlePaymentConfirm}
              disabled={submitting}
            >
              {submitting ? (
                <>
                  <ActivityIndicator size="small" color="#FFF" />
                  <Text style={[styles.finalBtnText, { marginLeft: 10 }]}>
                    {tokenizing ? 'Validando cartão...' : 'Processando pagamento...'}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.finalBtnText}>Finalizar Compra</Text>
                  <MaterialCommunityIcons name="check-decagram" size={22} color="#FFFFFF" />
                </>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.footerSpace} />
        </ScrollView>
      </View>

      <TouchableOpacity style={styles.fab}>
        <View style={styles.fabInner}>
          <MaterialCommunityIcons name="steering" size={24} color="#FFCF00" />
        </View>
      </TouchableOpacity>

      <BottomNav navigation={navigation} user={loggedUser} activeScreen="Home" />

      <AMPAlertModal
        visible={alertModalVisible}
        type={alertModalData.type}
        title={alertModalData.title}
        message={alertModalData.message}
        confirmButtonText={alertModalData.confirmButtonText}
        onConfirm={alertModalData.onConfirm}
      />

      <Modal
        visible={showInstallmentPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowInstallmentPicker(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowInstallmentPicker(false)}
        >
          <View style={styles.modalSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Escolha o parcelamento</Text>
            <ScrollView style={{ maxHeight: 320 }}>
              {(installmentOptions || []).map((opt) => {
                const selected = installments === opt.installments;
                return (
                  <TouchableOpacity
                    key={String(opt.installments)}
                    style={[styles.installmentRow, selected && styles.installmentRowSelected]}
                    onPress={() => { setInstallments(opt.installments); setShowInstallmentPicker(false); }}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.installmentLabel, selected && { color: '#FFF', fontWeight: '700' }]}>
                      {opt.recommended_message || `${opt.installments}x`}
                    </Text>
                    {selected && <MaterialCommunityIcons name="check" size={20} color="#FFF" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#ffffff',
    ...Platform.select({
      web: {
        position: 'absolute',
        top: 0, left: 0, right: 0, bottom: 0,
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      },
      default: { flex: 1 }
    })
  },
  mainContent: { flex: 1 },
  scrollView: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 120,
    flexGrow: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    position: 'relative',
    width: '100%',
    marginBottom: 18,
  },
  backButton: { position: 'absolute', left: 0 },
  screenTitle: { fontSize: 18, fontWeight: '800', color: '#000', textAlign: 'center' },

  planSummaryCard: {
    backgroundColor: '#FAFAFA',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EEE',
    marginBottom: 18,
  },
  planSummaryRow: { flexDirection: 'row', alignItems: 'center' },
  planSummaryTitle: { fontSize: 15, fontWeight: '700', color: '#111' },
  planSummaryDesc: { fontSize: 12, color: '#666', marginTop: 2 },
  priceSeparator: { height: 1, backgroundColor: '#EFEFEF', marginVertical: 12 },
  planSummaryTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLabel: { fontSize: 13, color: '#333', fontWeight: '600' },
  currencySymbol: { fontSize: 14, fontWeight: '700', color: '#000', marginRight: 4 },
  priceValue: { fontSize: 24, fontWeight: '800', color: '#000', lineHeight: 24 },

  cardVisual: {
    width: '100%',
    maxWidth: 400,
    aspectRatio: 1.6,
    borderRadius: 15,
    overflow: 'visible',
    marginBottom: 20,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    alignSelf: 'center',
    position: 'relative',
  },
  cardSide: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    borderRadius: 15,
    overflow: 'hidden',
    backfaceVisibility: 'hidden',
  },
  cardBack: { transform: [{ rotateY: '180deg' }] },
  cardBackground: {
    width: '100%',
    height: '100%',
    borderRadius: 15,
    padding: 20,
    justifyContent: 'space-between',
  },
  magneticStripe: {
    width: 'calc(100% + 40px)',
    height: 40,
    backgroundColor: '#000000',
    marginLeft: -20,
    marginTop: 10,
  },
  cvvArea: {
    backgroundColor: '#FFFFFF',
    width: '32%',
    height: 34,
    marginTop: 14,
    borderRadius: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 10,
  },
  cvvLabel: { fontSize: 10, fontWeight: 'bold', color: '#000', marginRight: 6 },
  cvvValue: { fontSize: 16, fontWeight: 'bold', color: '#000', letterSpacing: 2 },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  cardBrandContainer: { alignItems: 'flex-end' },
  chipContainer: { marginTop: 0 },
  chip: {
    width: 42,
    height: 30,
    backgroundColor: '#FFD700',
    borderRadius: 8,
    opacity: 0.9,
  },
  cardNumberContainer: { marginTop: 18 },
  cardNumberDisplay: {
    color: '#FFFFFF',
    fontSize: 20,
    letterSpacing: 3,
    fontWeight: '600',
  },
  cardBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 14,
  },
  cardLabel: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 10,
    marginBottom: 4,
    fontWeight: '500',
  },
  cardValueDisplay: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 1,
  },
  expiryContainer: { alignItems: 'flex-end' },

  form: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  sectionHeader: {
    fontSize: 14,
    fontWeight: '800',
    color: '#111',
    marginBottom: 4,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#222',
    marginBottom: 5,
    marginTop: 14,
  },
  input: {
    backgroundColor: '#F2F2F2',
    borderRadius: 10,
    height: 46,
    paddingHorizontal: 14,
    fontSize: 14,
    color: '#222',
    borderWidth: 1,
    borderColor: '#E5E5E5',
  },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  cvvContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F2F2F2',
    borderRadius: 10,
    paddingRight: 10,
    borderWidth: 1,
    borderColor: '#E5E5E5',
  },

  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F2F2F2',
    borderWidth: 1,
    borderColor: '#E5E5E5',
    borderRadius: 10,
    paddingHorizontal: 14,
    height: 46,
  },
  pickerButtonText: { fontSize: 14, color: '#222', fontWeight: '600' },

  helpRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 22,
    marginBottom: 8,
  },
  helpText: {
    marginLeft: 8,
    flex: 1,
    fontSize: 12,
    color: '#555',
    lineHeight: 16,
  },

  finalBtn: {
    backgroundColor: '#000',
    borderRadius: 14,
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
  },
  finalBtnText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    marginRight: 10,
  },
  fab: {
    position: 'absolute',
    right: 20, bottom: 20,
    width: 56, height: 56,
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

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 28,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 3,
    backgroundColor: '#DDD',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111',
    marginBottom: 10,
    textAlign: 'center',
  },
  installmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#EEE',
    borderRadius: 12,
    marginBottom: 8,
    backgroundColor: '#FAFAFA',
  },
  installmentRowSelected: {
    backgroundColor: '#000',
    borderColor: '#000',
  },
  installmentLabel: {
    fontSize: 14,
    color: '#222',
    fontWeight: '600',
  },
});

export default CardPaymentScreen;
