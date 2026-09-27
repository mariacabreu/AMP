import React, { useRef, useState } from 'react';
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
  const prefix = Platform.OS === 'web' ? '' : '';
  return { html: prefix + html };
}

const MercadoPagoTokenizer = ({
  publicKey,
  siteId = 'MLB',
  onReady,
  onResult,
  style,
}) => {
  const webViewRef = useRef(null);
  const [initialized, setInitialized] = useState(false);
  const pendingQueue = useRef([]);

  const sendMessage = (obj) => {
    const payload = { ...obj, __amp: true };
    const raw = JSON.stringify(payload);
    if (Platform.OS === 'web') {
      const iframe = webViewRef.current && (webViewRef.current.getIframeRef ? webViewRef.current.getIframeRef() : null);
      if (iframe && iframe.contentWindow) {
        try { iframe.contentWindow.postMessage(raw, '*'); return; } catch(_) {}
      }
      pendingQueue.current.push(payload);
      return;
    }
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
    sendMessage({ type: 'createCardToken', card });
  };

  const getPaymentMethods = (bin) => {
    sendMessage({ type: 'getPaymentMethods', bin });
  };

  const getInstallments = (amount, bin, paymentTypeId) => {
    sendMessage({ type: 'getInstallments', amount, bin, paymentTypeId });
  };

  const exposed = { init, createCardToken, getPaymentMethods, getInstallments };

  if (typeof onReady === 'function') {
    onReady(exposed);
  }

  const handleMessage = (event) => {
    let data = null;
    try {
      const raw = (event && event.nativeEvent && event.nativeEvent.data) || (event && event.data) || null;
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

  const source = buildHtmlSource(publicKey, siteId);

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
