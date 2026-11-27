import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, SafeAreaView, TouchableOpacity, ScrollView, Platform, Image } from 'react-native';
import { MaterialCommunityIcons, FontAwesome5, Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import BottomNav from '../NavBar/BottomNav';
import Header from '../Header/Header';
import axios from 'axios';
import API_BASE_URL from '../../api';
import { withBillingAddress } from '../../utils/billingAddress';
import AMPAlertModal from '../Common/AMPAlertModal';
import CustomSwitch from '../Settings/CustomSwitch';

const PLAN_PRICES = {
  mensal: 14.90,
  trimestral: 39.90,
  anual: 129.90,
};

const PLAN_LABELS = {
  mensal: 'Plano Mensal',
  trimestral: 'Plano Trimestral',
  anual: 'Plano Anual',
  free: 'Plano Gratuito',
};

const STATUS_LABELS = {
  authorized: 'Ativa',
  approved: 'Ativa',
  active: 'Ativa',
  pending: 'Pendente',
  in_process: 'Processando',
  cancelled: 'Cancelada',
  canceled: 'Cancelada',
  rejected: 'Rejeitada',
  error: 'Erro',
  inactive: 'Inativo',
};

const getStatusColor = (status) => {
  const s = String(status || '').toLowerCase();
  if (['authorized', 'approved', 'active'].includes(s)) return '#4CAF50';
  if (['pending', 'in_process'].includes(s)) return '#F5B301';
  return '#F44336';
};

const CARD_BRAND_ICONS = {
  visa: 'cc-visa',
  mastercard: 'cc-mastercard',
  amex: 'cc-amex',
  diners: 'cc-diners-club',
  discover: 'cc-discover',
  elo: 'credit-card',
  hipercard: 'credit-card',
};

const formatCurrency = (val) => {
  const num = Number(val) || 0;
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};

const formatDateBR = (isoStr) => {
  if (!isoStr) return '—';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return String(isoStr).slice(0, 10);
    return d.toLocaleDateString('pt-BR');
  } catch {
    return String(isoStr).slice(0, 10);
  }
};

const pad2 = (n) => String(n).padStart(2, '0');

const PremiumSettingsScreen = ({ navigation, route }) => {
  const loggedUser = route.params?.user;
  const userId = loggedUser?.id || 1;

  const [avatarUri, setAvatarUri] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [profileForm, setProfileForm] = useState(withBillingAddress({ full_name: '', email: '', phone: '' }, loggedUser));
  const [savingProfile, setSavingProfile] = useState(false);
  const [vehicles, setVehicles] = useState([]);
  const [isPremium, setIsPremium] = useState(false);
  const [planType, setPlanType] = useState('free');
  const [premiumExpiresAt, setPremiumExpiresAt] = useState(null);
  const [alertModalVisible, setAlertModalVisible] = useState(false);
  const [alertModalData, setAlertModalData] = useState({
    type: 'success',
    title: '',
    message: '',
    confirmButtonText: 'Ok',
    cancelButtonText: 'Cancelar',
    onConfirm: () => setAlertModalVisible(false),
    onCancel: () => setAlertModalVisible(false),
  });

  const [subscriptions, setSubscriptions] = useState([]);
  const [activeSubscription, setActiveSubscription] = useState(null);
  const [cards, setCards] = useState([]);
  const [loading, setLoading] = useState(false);
  const [autoRenew, setAutoRenew] = useState(true);

  const activeSubStatus = activeSubscription?.status || 'pending';
  const isActiveStatus = ['authorized', 'approved', 'pending', 'in_process'].includes(activeSubStatus);
  const isMensal = planType === 'mensal';
  const hasActiveSub = isPremium && activeSubscription;

  const nextPaymentDate = activeSubscription?.next_payment_date || premiumExpiresAt || null;
  const billingDay = activeSubscription?.billing_day || null;

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [statusRes, subsRes, cardsRes] = await Promise.all([
        axios.get(`${API_BASE_URL}/user/${userId}`).catch(() => ({ data: {} })),
        axios.get(`${API_BASE_URL}/payment/user/${userId}/subscriptions`).catch(() => ({ data: { subscriptions: [] } })),
        axios.get(`${API_BASE_URL}/payment/user/${userId}/cards`).catch(() => ({ data: { cards: [] } })),
      ]);

      const user = statusRes.data || {};
      const finalIsPremium = subsRes.data?.is_premium ?? user.is_premium ?? false;
      const finalPlanType = subsRes.data?.plan_type || user.plan_type || 'free';

      setIsPremium(finalIsPremium);
      setPlanType(finalPlanType);
      setPremiumExpiresAt(subsRes.data?.premium_expires_at || user.premium_expires_at || null);

      setProfileForm(withBillingAddress({
        full_name: user.full_name || loggedUser?.full_name || '',
        email: user.email || loggedUser?.email || '',
        phone: user.phone || loggedUser?.phone || '',
      }, user));
      if (user.avatar || user.avatar_url) setAvatarUri(user.avatar || user.avatar_url);

      const subsList = Array.isArray(subsRes.data?.subscriptions) ? subsRes.data.subscriptions : [];
      setSubscriptions(subsList);
      const active = subsList.find(
        (s) => ['authorized', 'approved', 'pending', 'in_process'].includes(String(s.status || '').toLowerCase())
      ) || subsList[0] || null;
      setActiveSubscription(active);
      setAutoRenew(active?.renewal_mode !== 'manual');

      setCards(Array.isArray(cardsRes.data?.cards) ? cardsRes.data.cards : []);
    } catch (err) {
      console.error('fetchData erro:', err);
    } finally {
      setLoading(false);
    }
  }, [userId, loggedUser]);

  const fetchNotifications = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/user/notifications/${userId}`);
      const data = Array.isArray(res.data?.notifications) ? res.data.notifications : [];
      setNotifications(data);
      setUnreadCount(data.filter((n) => !n.read).length);
    } catch (err) {
      console.error('fetchNotifications erro:', err);
    }
  };

  const markAllAsRead = async () => {
    try {
      await axios.post(`${API_BASE_URL}/user/notifications/mark-read/${userId}`);
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, [fetchData])
  );

  const showAlert = (type, title, message, onConfirm) => {
    setAlertModalData({
      type,
      title,
      message,
      confirmButtonText: type === 'confirm' ? 'Confirmar' : 'Ok',
      cancelButtonText: 'Cancelar',
      onConfirm: () => {
        setAlertModalVisible(false);
        if (onConfirm) onConfirm();
      },
      onCancel: () => setAlertModalVisible(false),
    });
    setAlertModalVisible(true);
  };

  const handleSaveProfile = async () => {
    try {
      setSavingProfile(true);
      await axios.put(`${API_BASE_URL}/user/${userId}`, profileForm);
      showAlert('success', 'Sucesso!', 'Perfil atualizado com sucesso!');
    } catch (err) {
      showAlert('error', 'Erro', 'Erro ao salvar perfil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleProfileFieldChange = (field, value) => {
    setProfileForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleChangePhoto = () => {
    showAlert('info', 'Aviso', 'Função de alterar foto em desenvolvimento');
  };

  const handleLogout = () => {
    navigation.navigate('Login');
  };

  const goToSubscribe = () => {
    navigation.navigate('PremiumPlan', { user: loggedUser });
  };

  const goToAddCard = () => {
    if (!isPremium) {
      goToSubscribe();
      return;
    }
    navigation.navigate('PaymentMethods', {
      user: loggedUser,
      planType: planType,
      returnTo: 'PremiumSettings',
    });
  };

  const handleSetDefaultCard = async (cardId) => {
    try {
      await axios.post(`${API_BASE_URL}/payment/card/${cardId}/default`);
      showAlert('success', 'Cartão padrão atualizado', 'O cartão foi definido como padrão para próximos pagamentos.');
      await fetchData();
    } catch (err) {
      showAlert('error', 'Erro', 'Não foi possível atualizar o cartão padrão.');
    }
  };

  const handleDeleteCard = (cardId, cardLastFour) => {
    showAlert('confirm', 'Excluir cartão?',
      `Deseja realmente excluir o cartão final ${cardLastFour || '****'}? Esta ação não pode ser desfeita.`,
      async () => {
        try {
          await axios.delete(`${API_BASE_URL}/payment/card/${cardId}`);
          await fetchData();
        } catch (err) {
          showAlert('error', 'Erro', 'Não foi possível excluir o cartão.');
        }
      }
    );
  };

  const handleBillingDayChange = async (day) => {
    if (!activeSubscription) return;
    showAlert('confirm', 'Alterar dia de vencimento?',
      `Deseja alterar o dia de débito para o dia ${day} de cada mês?`,
      async () => {
        try {
          await axios.patch(`${API_BASE_URL}/payment/subscription/${activeSubscription.id}`, { billing_day: day });
          await fetchData();
          showAlert('success', 'Dia alterado', 'O dia de vencimento foi atualizado.');
        } catch (err) {
          showAlert('error', 'Erro', err.response?.data?.error || 'Não foi possível alterar o dia.');
        }
      }
    );
  };

  const handleToggleAutoRenew = async (value) => {
    if (!activeSubscription) return;
    const newMode = value ? 'auto' : 'manual';
    showAlert('confirm', value ? 'Ativar renovação automática?' : 'Desativar renovação automática?',
      value
        ? 'Ao ativar, sua assinatura será renovada automaticamente no vencimento.'
        : 'Ao desativar, você precisará efetuar o pagamento manualmente ao vencer.',
      async () => {
        try {
          await axios.patch(`${API_BASE_URL}/payment/subscription/${activeSubscription.id}`, { renewal_mode: newMode });
          setAutoRenew(value);
          await fetchData();
        } catch (err) {
          showAlert('error', 'Erro', 'Não foi possível alterar a renovação automática.');
        }
      }
    );
  };

  const handleCancelSubscription = () => {
    if (!activeSubscription) return;
    showAlert('confirm', 'Cancelar assinatura?',
      'Deseja cancelar sua assinatura Premium? O acesso permanece ativo até o fim do período já pago.',
      async () => {
        try {
          await axios.post(`${API_BASE_URL}/payment/cancel/${activeSubscription.id}`);
          showAlert('success', 'Assinatura cancelada',
            'Sua assinatura foi cancelada. O Premium permanece ativo até o fim do período pago.');
          await fetchData();
        } catch (err) {
          showAlert('error', 'Erro', err.response?.data?.error || 'Não foi possível cancelar.');
        }
      }
    );
  };

  const handleChangePlan = () => {
    goToSubscribe();
  };

  const renderCardIcon = (brand) => {
    const key = String(brand || '').toLowerCase();
    const iconName = CARD_BRAND_ICONS[key] || 'credit-card';
    const set = CARD_BRAND_ICONS[key] ? FontAwesome5 : MaterialCommunityIcons;
    return set === FontAwesome5 ? (
      <FontAwesome5 name={iconName} size={34} color="#2C2C2C" />
    ) : (
      <MaterialCommunityIcons name={iconName} size={34} color="#2C2C2C" />
    );
  };

  const planPrice = PLAN_PRICES[planType];
  const planPriceLabel = planPrice ? formatCurrency(planPrice) : '—';
  const planPricePerPeriod = planType === 'mensal' ? '/mês' : planType === 'trimestral' ? '/trimestre' : planType === 'anual' ? '/ano' : '';

  return (
    <SafeAreaView style={styles.container}>
      <Header
        avatarUri={avatarUri}
        notifications={notifications}
        notificationCount={unreadCount}
        onMarkAllAsRead={markAllAsRead}
        profileForm={profileForm}
        onChangeField={handleProfileFieldChange}
        onChangePhoto={handleChangePhoto}
        onSaveProfile={handleSaveProfile}
        savingProfile={savingProfile}
        onLogout={handleLogout}
        isPremium={isPremium}
        planType={planType}
        premiumExpiresAt={premiumExpiresAt}
        navigation={navigation}
        loggedUser={loggedUser}
      />

      <View style={styles.mainContent}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={true}
        >
          <View style={styles.titleRow}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
              <Ionicons name="arrow-back" size={24} color="#000" />
            </TouchableOpacity>
            <View style={styles.titleIconWrap}>
              <MaterialCommunityIcons
                name={isPremium ? 'crown' : 'crown-outline'}
                size={26}
                color={isPremium ? '#FFCF00' : '#888'}
                style={styles.titleIcon}
              />
              <Text style={styles.screenTitle}>
                {isPremium ? 'MEU PREMIUM' : 'PREMIUM'}
              </Text>
            </View>
          </View>

          {!isPremium && (
            <View style={styles.noPlanCard}>
              <MaterialCommunityIcons name="crown-outline" size={56} color="#FFCF00" />
              <Text style={styles.noPlanTitle}>Você ainda não tem um plano Premium</Text>
              <Text style={styles.noPlanSub}>
                Desbloqueie IA preventiva, planejamento de viagens, relatórios avançados e muito mais.
              </Text>
              <TouchableOpacity style={styles.ctaButton} onPress={goToSubscribe}>
                <Text style={styles.ctaButtonText}>Contratar Plano Premium</Text>
              </TouchableOpacity>
            </View>
          )}

          {isPremium && (
            <>
              {/* ============== SEÇÃO 1: TIPO DO PLANO CONTRATADO ============== */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <MaterialCommunityIcons name="crown" size={22} color="#FFCF00" />
                  <Text style={styles.sectionTitle}>Plano Contratado</Text>
                </View>

                <View style={styles.planHero}>
                  <View style={styles.planHeroLeft}>
                    <Text style={styles.planName}>{PLAN_LABELS[planType] || 'Plano Premium'}</Text>
                    <View style={styles.planStatusRow}>
                      <View style={[styles.statusDot, { backgroundColor: getStatusColor(activeSubStatus) }]} />
                      <Text style={styles.statusText}>{STATUS_LABELS[activeSubStatus] || 'Ativa'}</Text>
                    </View>
                  </View>
                  <View style={styles.planHeroRight}>
                    <Text style={styles.planPriceBig}>{planPriceLabel}</Text>
                    <Text style={styles.planPricePeriod}>{planPricePerPeriod}</Text>
                  </View>
                </View>

                <View style={styles.infoGrid}>
                  <View style={styles.infoCell}>
                    <MaterialCommunityIcons name="calendar-today" size={18} color="#888" />
                    <View style={styles.infoCellText}>
                      <Text style={styles.infoLabel}>Próximo pagamento</Text>
                      <Text style={styles.infoValue}>{formatDateBR(nextPaymentDate)}</Text>
                    </View>
                  </View>
                  <View style={styles.infoCell}>
                    <MaterialCommunityIcons name="calendar-end" size={18} color="#888" />
                    <View style={styles.infoCellText}>
                      <Text style={styles.infoLabel}>Expira em</Text>
                      <Text style={styles.infoValue}>{formatDateBR(premiumExpiresAt)}</Text>
                    </View>
                  </View>
                  {billingDay && (
                    <View style={styles.infoCell}>
                      <MaterialCommunityIcons name="cash-multiple" size={18} color="#888" />
                      <View style={styles.infoCellText}>
                        <Text style={styles.infoLabel}>Dia de débito</Text>
                        <Text style={styles.infoValue}>Todo dia {billingDay}</Text>
                      </View>
                    </View>
                  )}
                  {activeSubscription?.created_at && (
                    <View style={styles.infoCell}>
                      <MaterialCommunityIcons name="calendar-plus" size={18} color="#888" />
                      <View style={styles.infoCellText}>
                        <Text style={styles.infoLabel}>Assinado em</Text>
                        <Text style={styles.infoValue}>{formatDateBR(activeSubscription.created_at)}</Text>
                      </View>
                    </View>
                  )}
                </View>

                <View style={styles.actionRow}>
                  <TouchableOpacity style={styles.secondaryButton} onPress={handleChangePlan}>
                    <MaterialCommunityIcons name="swap-horizontal" size={18} color="#2C2C2C" />
                    <Text style={styles.secondaryButtonText}>Trocar / Fazer Upgrade</Text>
                  </TouchableOpacity>
                  {isActiveStatus && (
                    <TouchableOpacity style={[styles.secondaryButton, styles.dangerButton]} onPress={handleCancelSubscription}>
                      <MaterialCommunityIcons name="cancel" size={18} color="#F44336" />
                      <Text style={[styles.secondaryButtonText, styles.dangerText]}>Cancelar Assinatura</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* ============== SEÇÃO 2: RENOVAÇÃO AUTOMÁTICA / VENCIMENTO ============== */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <MaterialCommunityIcons name="refresh-circle" size={22} color="#FFCF00" />
                  <Text style={styles.sectionTitle}>Renovação e Vencimento</Text>
                </View>

                <View style={styles.switchRow}>
                  <View style={styles.switchTextWrap}>
                    <MaterialCommunityIcons name="autorenew" size={20} color="#2C2C2C" style={{ marginRight: 10 }} />
                    <View style={styles.switchLabelWrap}>
                      <Text style={styles.switchLabel}>Renovação automática</Text>
                      <Text style={styles.switchSub}>
                        {autoRenew
                          ? 'Sua assinatura é renovada automaticamente no vencimento.'
                          : 'Você precisará pagar manualmente ao vencer cada período.'}
                      </Text>
                    </View>
                  </View>
                  <CustomSwitch value={autoRenew} onValueChange={handleToggleAutoRenew} />
                </View>

                {isMensal && activeSubscription && (
                  <View style={styles.billingDaySection}>
                    <Text style={styles.subSectionTitle}>Dia de débito mensal</Text>
                    <Text style={styles.subSectionSub}>
                      Alterar o dia de débito afetará apenas os próximos ciclos de cobrança (1 a 28).
                    </Text>
                    <View style={styles.billingDayGrid}>
                      {[1, 5, 10, 15, 20, 25, 28].map((day) => (
                        <TouchableOpacity
                          key={day}
                          style={[
                            styles.billingDayChip,
                            billingDay === day && styles.billingDayChipActive,
                          ]}
                          onPress={() => handleBillingDayChange(day)}
                          activeOpacity={0.8}
                        >
                          <Text
                            style={[
                              styles.billingDayChipText,
                              billingDay === day && styles.billingDayChipTextActive,
                            ]}
                          >
                            Dia {day}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {billingDay && (
                      <Text style={styles.billingDayInfo}>
                        Próximo débito em: {formatDateBR(activeSubscription.next_payment_date) || `dia ${billingDay}`}
                      </Text>
                    )}
                  </View>
                )}

                {!isMensal && activeSubscription && (
                  <View style={styles.longPlanInfo}>
                    <MaterialCommunityIcons name="information-outline" size={20} color="#1976D2" style={{ marginRight: 8 }} />
                    <View>
                      <Text style={styles.longPlanInfoTitle}>
                        {planType === 'trimestral' ? 'Plano Trimestral' : 'Plano Anual'}
                      </Text>
                      <Text style={styles.longPlanInfoText}>
                        Próxima cobrança: {formatDateBR(activeSubscription.next_payment_date)}.
                      </Text>
                      <Text style={styles.longPlanInfoText}>
                        Valor: {formatCurrency(PLAN_PRICES[planType])} por {planType === 'trimestral' ? 'trimestre' : 'ano'}.
                      </Text>
                    </View>
                  </View>
                )}
              </View>

              {/* ============== SEÇÃO 4: LISTA DE CARTÕES CADASTRADOS ============== */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <MaterialCommunityIcons name="wallet-outline" size={22} color="#FFCF00" />
                  <Text style={styles.sectionTitle}>Cartões Cadastrados</Text>
                </View>

                {cards.length === 0 ? (
                  <View style={styles.emptySmallBox}>
                    <Text style={styles.emptySmallText}>Nenhum cartão salvo ainda.</Text>
                  </View>
                ) : (
                  cards.map((card) => (
                    <View key={card.id} style={styles.cardListItem}>
                      <View style={styles.cardListItemLeft}>
                        {renderCardIcon(card.card_brand)}
                        <View style={{ marginLeft: 12, flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={styles.cardListItemBrand}>
                              {String(card.card_brand || 'Cartão').toUpperCase()}
                            </Text>
                            {card.is_default && (
                              <View style={styles.inlineBadge}>
                                <Text style={styles.inlineBadgeText}>Padrão</Text>
                              </View>
                            )}
                          </View>
                          <Text style={styles.cardListItemNumber}>
                            •••• •••• •••• {card.card_last_four_digits || '****'}
                          </Text>
                          {card.cardholder_name && (
                            <Text style={styles.cardListItemHolder}>{card.cardholder_name}</Text>
                          )}
                          {card.expiration_month && card.expiration_year && (
                            <Text style={styles.cardListItemExp}>
                              Validade {pad2(card.expiration_month)}/{String(card.expiration_year).slice(-2)}
                            </Text>
                          )}
                        </View>
                      </View>
                      <View style={styles.cardListItemActions}>
                        {!card.is_default && (
                          <TouchableOpacity
                            style={styles.iconAction}
                            onPress={() => handleSetDefaultCard(card.id)}
                            activeOpacity={0.7}
                          >
                            <MaterialCommunityIcons name="star-outline" size={20} color="#FFB300" />
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={styles.iconAction}
                          onPress={() => handleDeleteCard(card.id, card.card_last_four_digits)}
                          activeOpacity={0.7}
                        >
                          <MaterialCommunityIcons name="trash-can-outline" size={20} color="#F44336" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))
                )}

                <TouchableOpacity style={styles.addCardButton} onPress={goToAddCard}>
                  <MaterialCommunityIcons name="credit-card-plus-outline" size={20} color="#fff" />
                  <Text style={styles.addCardButtonText}>Adicionar novo cartão</Text>
                </TouchableOpacity>
              </View>

              {/* ============== SEÇÃO 6: DADOS TÉCNICOS / AJUDA ============== */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <MaterialCommunityIcons name="help-circle-outline" size={22} color="#FFCF00" />
                  <Text style={styles.sectionTitle}>Informações e Suporte</Text>
                </View>

                {activeSubscription?.mp_preapproval_id && (
                  <View style={styles.techRow}>
                    <Text style={styles.techLabel}>ID da assinatura (Mercado Pago)</Text>
                    <Text style={styles.techValue} numberOfLines={1}>{activeSubscription.mp_preapproval_id}</Text>
                  </View>
                )}
                {activeSubscription?.mp_payment_id && (
                  <View style={styles.techRow}>
                    <Text style={styles.techLabel}>Último ID de pagamento</Text>
                    <Text style={styles.techValue} numberOfLines={1}>{activeSubscription.mp_payment_id}</Text>
                  </View>
                )}
                <View style={styles.techRow}>
                  <Text style={styles.techLabel}>Email cadastrado para cobrança</Text>
                  <Text style={styles.techValue}>{profileForm.email || loggedUser?.email || '—'}</Text>
                </View>

                <View style={styles.helpBox}>
                  <MaterialCommunityIcons name="shield-check-outline" size={22} color="#1976D2" />
                  <View style={{ marginLeft: 10, flex: 1 }}>
                    <Text style={styles.helpBoxTitle}>Pagamentos 100% seguros</Text>
                    <Text style={styles.helpBoxText}>
                      Todas as cobranças são processadas pelo Mercado Pago com criptografia de ponta a ponta.
                      Não armazenamos os dados completos do seu cartão em nossos servidores.
                    </Text>
                  </View>
                </View>
              </View>
            </>
          )}

          <View style={styles.footerSpace} />
        </ScrollView>
      </View>

      <BottomNav navigation={navigation} user={loggedUser} activeScreen="Home" />

      <AMPAlertModal
        visible={alertModalVisible}
        type={alertModalData.type}
        title={alertModalData.title}
        message={alertModalData.message}
        confirmButtonText={alertModalData.confirmButtonText}
        cancelButtonText={alertModalData.cancelButtonText}
        onConfirm={alertModalData.onConfirm}
        onCancel={alertModalData.onCancel}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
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
    }),
  },
  mainContent: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
    ...Platform.select({
      web: { overflowY: 'scroll' },
    }),
  },
  scrollContent: {
    paddingHorizontal: 15,
    paddingTop: 10,
    paddingBottom: 120,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    marginBottom: 16,
    position: 'relative',
    width: '100%',
  },
  backButton: {
    position: 'absolute',
    left: 10,
    padding: 4,
  },
  titleIconWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleIcon: {
    marginRight: 8,
  },
  screenTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#000000',
  },
  noPlanCard: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 40,
    marginVertical: 10,
    borderRadius: 16,
    backgroundColor: '#FFFDF4',
    borderWidth: 2,
    borderColor: '#FFE082',
    borderStyle: 'dashed',
  },
  noPlanTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#2C2C2C',
    marginTop: 16,
    marginBottom: 8,
    textAlign: 'center',
  },
  noPlanSub: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  ctaButton: {
    backgroundColor: '#FFCF00',
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
  },
  ctaButtonText: {
    color: '#000',
    fontWeight: '800',
    fontSize: 15,
  },
  sectionCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 18,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: '#F0F0F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#111',
    marginLeft: 8,
  },
  planHero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 18,
    borderRadius: 14,
    backgroundColor: '#FFFBEB',
    marginBottom: 18,
    borderWidth: 1,
    borderColor: '#FFE082',
  },
  planHeroLeft: {
    flex: 1,
  },
  planName: {
    fontSize: 22,
    fontWeight: '800',
    color: '#111',
    marginBottom: 6,
  },
  planStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  statusText: {
    fontSize: 13,
    color: '#555',
    fontWeight: '600',
  },
  planHeroRight: {
    alignItems: 'flex-end',
  },
  planPriceBig: {
    fontSize: 26,
    fontWeight: '800',
    color: '#000',
  },
  planPricePeriod: {
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  infoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -6,
    marginBottom: 14,
  },
  infoCell: {
    width: '50%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  infoCellText: {
    marginLeft: 8,
    flex: 1,
  },
  infoLabel: {
    fontSize: 11,
    color: '#999',
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#222',
    marginTop: 2,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#F5F5F5',
    marginRight: 10,
    marginBottom: 8,
  },
  dangerButton: {
    backgroundColor: '#FFEBEE',
  },
  secondaryButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2C2C2C',
    marginLeft: 6,
  },
  dangerText: {
    color: '#C62828',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  switchTextWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 16,
  },
  switchLabelWrap: {
    flex: 1,
  },
  switchLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: '#111',
  },
  switchSub: {
    fontSize: 12,
    color: '#777',
    marginTop: 3,
    lineHeight: 16,
  },
  subSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#333',
    marginTop: 8,
    marginBottom: 4,
  },
  subSectionSub: {
    fontSize: 12,
    color: '#888',
    marginBottom: 12,
    lineHeight: 16,
  },
  billingDaySection: {
    marginTop: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#EEE',
  },
  billingDayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  billingDayChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: '#F5F5F5',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  billingDayChipActive: {
    backgroundColor: '#FFF8E1',
    borderColor: '#FFCF00',
  },
  billingDayChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#555',
  },
  billingDayChipTextActive: {
    color: '#B27300',
  },
  billingDayInfo: {
    marginTop: 10,
    fontSize: 12,
    color: '#555',
    fontStyle: 'italic',
  },
  longPlanInfo: {
    marginTop: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#EEE',
    flexDirection: 'row',
  },
  longPlanInfoTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#1565C0',
    marginBottom: 2,
  },
  longPlanInfoText: {
    fontSize: 12,
    color: '#444',
    marginTop: 2,
    lineHeight: 16,
  },
  emptySmallBox: {
    paddingVertical: 20,
  },
  emptySmallText: {
    color: '#888',
    fontSize: 13,
    textAlign: 'center',
  },
  cardListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#F2F2F2',
  },
  cardListItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  cardListItemBrand: {
    fontSize: 12,
    fontWeight: '800',
    color: '#333',
    letterSpacing: 0.5,
  },
  cardListItemNumber: {
    fontSize: 15,
    fontWeight: '600',
    color: '#222',
    marginTop: 3,
    letterSpacing: 1,
  },
  cardListItemHolder: {
    fontSize: 11,
    color: '#777',
    marginTop: 3,
    textTransform: 'uppercase',
  },
  cardListItemExp: {
    fontSize: 11,
    color: '#777',
    marginTop: 2,
  },
  inlineBadge: {
    backgroundColor: '#FFF8E1',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 8,
  },
  inlineBadgeText: {
    fontSize: 10,
    color: '#B27300',
    fontWeight: '800',
  },
  cardListItemActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconAction: {
    padding: 8,
    marginLeft: 4,
  },
  addCardButton: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#2C2C2C',
  },
  addCardButtonText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 14,
    marginLeft: 8,
  },
  techRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F2F2F2',
  },
  techLabel: {
    fontSize: 12,
    color: '#888',
    fontWeight: '600',
    maxWidth: '60%',
  },
  techValue: {
    fontSize: 12,
    color: '#333',
    fontWeight: '700',
    maxWidth: '50%',
    textAlign: 'right',
  },
  helpBox: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 14,
    backgroundColor: '#E3F2FD',
    borderRadius: 12,
  },
  helpBoxTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0D47A1',
    marginBottom: 3,
  },
  helpBoxText: {
    fontSize: 12,
    color: '#1565C0',
    lineHeight: 16,
  },
  footerSpace: {
    height: 10,
  },
});

export default PremiumSettingsScreen;
