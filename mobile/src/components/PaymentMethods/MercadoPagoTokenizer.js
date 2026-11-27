import React, { useRef, useState, useEffect } from 'react';
import { Platform } from 'react-native';
import { WebView } from 'react-native-webview';

const TOKENIZER_HTML_TEMPLATE = (publicKey, siteId = 'MLB') => `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>MP Tokenizer</title>
  <style>
    html, body { margin:0; padding:0; background:transparent; width:0; height:0; overflow:hidden; opacity:0; }
  </style>
  <script src="https://sdk.mercadopago.com/js/v2"></script>
  <script>
    (function(){
      var pk = ${JSON.stringify(publicKey)};
      var siteId = ${JSON.stringify(siteId)};
      var mp = null;
      var ready = false;
      var pendingMsgs = [];
      function postResult(payload) {
        var str = JSON.stringify(payload);
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
          window.ReactNativeWebView.postMessage(str);
        } else if (window.parent && window.parent !== window) {
          try { window.parent.postMessage(str, '*'); } catch(e){}
        }
      }
      function flushPending() {
        while (pendingMsgs.length) {
          var msg = pendingMsgs.shift();
          handleRequest(msg);
        }
      }
      function handleRequest(msg) {
        if (msg && msg.type === 'init' && !mp) {
          try {
            if (msg.publicKey) pk = msg.publicKey;
            if (msg.siteId) siteId = msg.siteId;
            mp = new MercadoPago(pk, { locale: 'pt-BR', siteId: siteId });
            ready = true;
            postResult({ __amp: true, type: 'init', ok: true });
            flushPending();
          } catch (e) {
            postResult({ __amp: true, type: 'init', ok: false, error: String(e && e.message || e) });
          }
          return;
        }
        if (!mp || !ready) { pendingMsgs.push(msg); return; }
        if (msg && msg.type === 'createCardToken') {
          var card = msg.card || {};
          var cardNumber = String(card.cardNumber || card.number || '').replace(/\s+/g,'');
          var expirationMonth = String(card.expirationMonth || '').trim();
          var expirationYear = String(card.expirationYear || '').trim();
          var cardholderName = String(card.cardholderName || card.name || '').trim();
          var securityCode = String(card.securityCode || card.cvv || '').trim();
          var docType = String(card.identificationType || card.docType || 'CPF').trim();
          var docNumber = String(card.identificationNumber || card.docNumber || '').replace(/[^\d]/g,'');
          try {
            var cardTokenData = {
              cardNumber: cardNumber,
              expirationMonth: expirationMonth,
              expirationYear: expirationYear,
              cardholderName: cardholderName,
              securityCode: securityCode,
              identificationType: docType,
              identificationNumber: docNumber
            };
            mp.card.createToken(cardTokenData).then(function(result){
              postResult({
                __amp: true,
                type: 'createCardToken',
                ok: !!result && !!result.id,
                token: (result && result.id) || null,
                status: (result && result.status) || null,
                payment_method_id: (result && result.payment_method && result.payment_method.id) || (result && result.payment_method_id) || null,
                issuer_id: (result && result.card && result.card.issuer && result.card.issuer.id) || null,
                card_data: result || null,
                error: null
              });
            }).catch(function(err){
              var msg1 = (err && err.message) || (err && err.cause && err.cause[0] && err.cause[0].description) || String(err);
              postResult({
                __amp: true,
                type: 'createCardToken',
                ok: false,
                token: null,
                error: msg1,
                raw: (typeof err === 'object' ? JSON.stringify(err, null, 0) : null)
              });
            });
          } catch (e) {
            postResult({ __amp: true, type: 'createCardToken', ok: false, error: String(e && e.message || e) });
          }
        } else if (msg && msg.type === 'getPaymentMethods') {
          try {
            mp.getPaymentMethods({
              bin: String(msg.bin || '').replace(/\s+/g,'')
            }).then(function(result){
              postResult({ __amp: true, type: 'getPaymentMethods', ok: true, data: result || [] });
            }).catch(function(e){
              postResult({ __amp: true, type: 'getPaymentMethods', ok: false, error: String(e && e.message || e) });
            });
          } catch (e) {
            postResult({ __amp: true, type: 'getPaymentMethods', ok: false, error: String(e && e.message || e) });
          }
        } else if (msg && msg.type === 'getInstallments') {
          try {
            mp.getInstallments({
              amount: msg.amount,
              bin: String(msg.bin || '').replace(/\s+/g,''),
              paymentTypeId: msg.paymentTypeId
            }).then(function(result){
              postResult({ __amp: true, type: 'getInstallments', ok: true, data: result || [] });
            }).catch(function(e){
              postResult({ __amp: true, type: 'getInstallments', ok: false, error: String(e && e.message || e) });
            });
          } catch (e) {
            postResult({ __amp: true, type: 'getInstallments', ok: false, error: String(e && e.message || e) });
          }
        }
      }
      window.addEventListener('message', function(e){
        try {
          var data = e.data;
          if (!data) return;
          if (typeof data === 'string') data = JSON.parse(data);
          if (data && data.__amp) handleRequest(data);
        } catch(_) {}
      }, false);
      postResult({ __amp: true, type: 'loaded' });
      if (typeof MercadoPago !== 'undefined' && pk) {
        try {
          mp = new MercadoPago(pk, { locale: 'pt-BR', siteId: siteId });
          ready = true;
          postResult({ __amp: true, type: 'init', ok: true });
          flushPending();
        } catch(e){}
      }
    })();
  </script>
</head>
<body></body>
</html>`;

function buildHtmlSource(publicKey, siteId) {
  const html = TOKENIZER_HTML_TEMPLATE(publicKey || '', siteId || 'MLB');
  return { html };
}

const MP_API_BASE = 'https://api.mercadopago.com';

async function mpFetchJson(url) {
  const res = await fetch(url);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const cause = data && data.cause && data.cause[0];
    throw new Error((cause && cause.description) || (data && data.message) || 'Falha ao consultar o Mercado Pago.');
  }
  return data;
}

// Tokeniza o cartão na web usando o endpoint público do MP (o mesmo consumido pelo SDK v2)
async function mpCreateCardTokenWeb(publicKey, card) {
  const cardNumber = String(card.cardNumber || card.number || '').replace(/\s+/g, '');
  const body = {
    card_number: cardNumber,
    expiration_month: String(card.expirationMonth || '').trim(),
    expiration_year: String(card.expirationYear || '').trim(),
    security_code: String(card.securityCode || card.cvv || '').trim(),
    cardholder: {
      name: String(card.cardholderName || card.name || '').trim(),
      identification: {
        type: String(card.identificationType || card.docType || 'CPF').trim(),
        number: String(card.identificationNumber || card.docNumber || '').replace(/[^\d]/g, ''),
      },
    },
  };
  const url = `${MP_API_BASE}/v1/card_tokens?public_key=${encodeURIComponent(publicKey || '')}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || !data.id) {
    const cause = data && data.cause && data.cause[0];
    throw new Error((cause && cause.description) || (data && data.message) || 'Não foi possível validar os dados do cartão.');
  }
  return data;
}

async function mpGetPaymentMethodsWeb(publicKey, bin) {
  const cleanBin = String(bin || '').replace(/\s+/g, '');
  return mpFetchJson(
    `${MP_API_BASE}/v1/payment_methods?public_key=${encodeURIComponent(publicKey || '')}&bin=${encodeURIComponent(cleanBin)}`
  );
}

async function mpGetInstallmentsWeb(publicKey, amount, bin, paymentTypeId) {
  const cleanBin = String(bin || '').replace(/\s+/g, '');
  let url = `${MP_API_BASE}/v1/payment_methods/installments?public_key=${encodeURIComponent(publicKey || '')}` +
    `&amount=${encodeURIComponent(amount)}&bin=${encodeURIComponent(cleanBin)}`;
  if (paymentTypeId) url += `&payment_type_id=${encodeURIComponent(paymentTypeId)}`;
  return mpFetchJson(url);
}

const MercadoPagoTokenizer = ({
  publicKey,
  siteId = 'MLB',
  onReady,
  onResult,
  style,
}) => {
  const isWeb = Platform.OS === 'web';
  const webViewRef = useRef(null);
  const [initialized, setInitialized] = useState(false);
  const pendingQueue = useRef([]);

  const emit = (payload) => {
    if (typeof onResult === 'function') onResult({ __amp: true, ...payload });
  };

  // Nativo: envia mensagem para dentro do WebView (protocolo postMessage)
  const sendMessage = (obj) => {
    const payload = { ...obj, __amp: true };
    const raw = JSON.stringify(payload);
    if (webViewRef.current && webViewRef.current.injectJavaScript) {
      const script = `
        (function(){
          try {
            var data = ${raw};
            var ev = new MessageEvent('message', { data: data });
            window.dispatchEvent(ev);
          } catch(e) {}
        })();
        true;
      `;
      webViewRef.current.injectJavaScript(script);
    } else {
      pendingQueue.current.push(payload);
    }
  };

  const init = (opts = {}) => {
    sendMessage({
      type: 'init',
      publicKey: opts.publicKey || publicKey || '',
      siteId: opts.siteId || siteId || 'MLB',
    });
  };

  const createCardToken = (card) => {
    if (!isWeb) {
      sendMessage({ type: 'createCardToken', card });
      return;
    }
    if (!publicKey) {
      emit({
        type: 'createCardToken', ok: false, token: null,
        error: 'Meio de pagamento indisponível. Recarregue a página e tente novamente.',
      });
      return;
    }
    (async () => {
      try {
        const tokenData = await mpCreateCardTokenWeb(publicKey, card);
        let paymentMethodId = (tokenData.payment_method && tokenData.payment_method.id) || null;
        const issuerId = (tokenData.card && tokenData.card.issuer && tokenData.card.issuer.id) || null;
        if (!paymentMethodId) {
          try {
            const binDigits = tokenData.first_six_digits
              || String(card.cardNumber || '').replace(/\s+/g, '').slice(0, 6);
            const methods = await mpGetPaymentMethodsWeb(publicKey, binDigits);
            if (Array.isArray(methods) && methods.length && methods[0].id) {
              paymentMethodId = methods[0].id;
            }
          } catch (_) { /* backend aplica fallback de bandeira */ }
        }
        emit({
          type: 'createCardToken',
          ok: true,
          token: tokenData.id,
          status: tokenData.status || null,
          payment_method_id: paymentMethodId,
          issuer_id: issuerId,
          card_data: tokenData,
          error: null,
        });
      } catch (err) {
        emit({ type: 'createCardToken', ok: false, token: null, error: (err && err.message) || String(err) });
      }
    })();
  };

  const getPaymentMethods = (bin) => {
    if (!isWeb) {
      sendMessage({ type: 'getPaymentMethods', bin });
      return;
    }
    if (!publicKey) return;
    mpGetPaymentMethodsWeb(publicKey, bin)
      .then((data) => emit({ type: 'getPaymentMethods', ok: true, data: data || [] }))
      .catch((err) => emit({ type: 'getPaymentMethods', ok: false, error: (err && err.message) || String(err) }));
  };

  const getInstallments = (amount, bin, paymentTypeId) => {
    if (!isWeb) {
      sendMessage({ type: 'getInstallments', amount, bin, paymentTypeId });
      return;
    }
    if (!publicKey) return;
    mpGetInstallmentsWeb(publicKey, amount, bin, paymentTypeId)
      .then((data) => emit({ type: 'getInstallments', ok: true, data: data || [] }))
      .catch((err) => emit({ type: 'getInstallments', ok: false, error: (err && err.message) || String(err) }));
  };

  const exposed = { init, createCardToken, getPaymentMethods, getInstallments };

  if (typeof onReady === 'function') {
    onReady(exposed);
  }

  // Nativo: recebe mensagens do WebView
  const handleData = (raw) => {
    let data = null;
    try {
      if (!raw) return;
      data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch(_) {
      return;
    }
    if (!data || !data.__amp) return;

    if (data.type === 'loaded' && !initialized) {
      init();
      return;
    }
    if (data.type === 'init') {
      setInitialized(true);
      if (pendingQueue.current && pendingQueue.current.length) {
        const q = pendingQueue.current.slice();
        pendingQueue.current = [];
        q.forEach(p => sendMessage(p));
      }
    }
    if (typeof onResult === 'function') onResult(data);
  };

  const handleMessage = (event) => {
    handleData((event && event.nativeEvent && event.nativeEvent.data) || (event && event.data) || null);
  };

  // Web: fica "pronto" assim que a public key estiver disponível
  useEffect(() => {
    if (!isWeb || !publicKey) return undefined;
    setInitialized(true);
    emit({ type: 'init', ok: true });
    return undefined;
  }, [isWeb, publicKey]);

  const source = buildHtmlSource(publicKey, siteId);

  // Web: tokenização é feita via API do MP (nenhum elemento visível é renderizado)
  if (isWeb) {
    return null;
  }

  return (
    <WebView
      ref={webViewRef}
      originWhitelist={['*']}
      source={source}
      onMessage={handleMessage}
      javaScriptEnabled={true}
      domStorageEnabled={true}
      mixedContentMode="always"
      allowsInlineMediaPlayback={true}
      scrollEnabled={false}
      style={[{
        width: 1, height: 1, opacity: 0, position: 'absolute', top: -9999, left: -9999,
      }, style || {}]}
      pointerEvents="none"
    />
  );
};

export default MercadoPagoTokenizer;
