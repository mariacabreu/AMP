const getBaseUrl = () => {
  const isLocal = (
    typeof window !== 'undefined' &&
    (window.location?.hostname === 'localhost' ||
      window.location?.hostname === '127.0.0.1' ||
      window.location?.hostname?.startsWith('192.') ||
      window.location?.hostname?.startsWith('10.') ||
      window.location?.hostname?.startsWith('172.'))
  );

  if (__DEV__ || isLocal) {
    // Usa 127.0.0.1 literal (IPv4) para evitar que Chrome
    // tente ::1 (IPv6 loopback) primeiro e falhe ERR_FAILED
    return 'http://127.0.0.1:5000';
  }

  return 'https://amp-project-back.onrender.com';
};

const API_BASE_URL = getBaseUrl();

export default API_BASE_URL;