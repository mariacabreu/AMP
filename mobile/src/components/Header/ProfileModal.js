import React, { useState, useEffect } from 'react';
import { View, Text, Image, StyleSheet, TouchableOpacity, ScrollView, Modal, TextInput, Pressable, Platform, ActivityIndicator } from 'react-native';
import { Ionicons, FontAwesome5, MaterialCommunityIcons } from '@expo/vector-icons';
import { getPlanInfo, canAddVehicle, getVehicleLimitLabel } from '../../utils/planLimits';
import { useLanguage } from '../../contexts/LanguageContext';

const _cleanCep = (value) => String(value || '').replace(/\D/g, '').slice(0, 8);

const formatCEP = (text) => {
  const cleaned = String(text || '').replace(/\D/g, '').slice(0, 8);
  if (cleaned.length >= 5) {
    return `${cleaned.slice(0, 5)}-${cleaned.slice(5, 8)}`;
  }
  return cleaned;
};

const ProfileModal = ({
  visible,
  onClose,
  profileForm = { full_name: '', email: '', phone: '' },
  onChangeField,
  avatarUri,
  onChangePhoto,
  onSave,
  saving,
  onLogout,
  isPremium = false,
  planType,
  premiumExpiresAt,
  vehicle = null,
  navigation,
  loggedUser
}) => {
  const { t } = useLanguage();
  const planInfo = getPlanInfo(planType);

  const formatDateBr = (iso) => {
    if (!iso) return null;
    try {
      const dt = new Date(iso);
      if (isNaN(dt.getTime())) return null;
      const d = String(dt.getDate()).padStart(2, '0');
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const y = dt.getFullYear();
      return `${d}/${m}/${y}`;
    } catch {
      return null;
    }
  };

  const expiresBr = formatDateBr(premiumExpiresAt || loggedUser?.premium_expires_at);

  const [cepLoading, setCepLoading] = useState(false);
  const [lastCepLookup, setLastCepLookup] = useState('');

  // Exibe o valor do formulário e, enquanto ele não existir, o salvo no usuário logado
  const billingValue = (field) => profileForm?.[field] ?? loggedUser?.[field] ?? '';
  const billingFilled = (field) => String(profileForm?.[field] ?? '').trim().length > 0;
  const billingCleanCep = _cleanCep(billingValue('billing_cep'));

  const applyBillingField = (field, value) => {
    if (onChangeField) onChangeField(field, value);
  };

  const lookupCep = async ({ silent } = {}) => {
    const clean = _cleanCep(billingValue('billing_cep'));
    if (clean.length !== 8 || cepLoading) return;

    setCepLoading(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`);
      const data = await res.json();
      if (!res.ok || data?.erro) return;

      if (data?.logradouro && !billingFilled('billing_street')) {
        applyBillingField('billing_street', data.logradouro);
      }
      if (data?.bairro && !billingFilled('billing_neighborhood')) {
        applyBillingField('billing_neighborhood', data.bairro);
      }
      if (data?.localidade && !billingFilled('billing_city')) {
        applyBillingField('billing_city', data.localidade);
      }
      if (data?.uf && String(profileForm?.billing_state ?? '').trim().length !== 2) {
        applyBillingField('billing_state', String(data.uf).toUpperCase().slice(0, 2));
      }
    } catch (e) {
      if (!silent) console.warn('Falha ao consultar CEP:', e?.message);
    } finally {
      setCepLoading(false);
    }
  };

  useEffect(() => {
    if (billingCleanCep.length !== 8) return;
    if (billingCleanCep === lastCepLookup) return;
    setLastCepLookup(billingCleanCep);
    lookupCep({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billingCleanCep, lastCepLookup]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.profileModalCard} onPress={() => {}}>
          <View style={styles.modalHandle} />

          <View style={styles.modalHeaderRow}>
            <Text style={styles.modalTitle}>{t('header_profile_title')}</Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={26} color="#000000" />
            </TouchableOpacity>
          </View>

          <View style={styles.planBadgeWrap}>
            <TouchableOpacity
              style={[styles.planBadge, isPremium ? styles.planBadgePremium : styles.planBadgeFree]}
              onPress={() => {
                onClose();
                navigation.navigate('PremiumPlan', { user: loggedUser });
              }}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons
                name="crown"
                size={16}
                color="#FFCF00"
                style={styles.planBadgeIcon}
              />
              <Text style={[styles.planBadgeText, isPremium ? styles.planBadgeTextPremium : styles.planBadgeTextFree]}>
                {(isPremium ? t('header_plan_premium') : t('header_plan_free')).toUpperCase()}
              </Text>
            </TouchableOpacity>
            {isPremium && expiresBr ? (
              <Text style={styles.expiresText}>Válido até {expiresBr}</Text>
            ) : null}
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.avatarSection}>
              <View style={styles.avatarLarge}>
                {avatarUri ? (
                  <Image source={{ uri: avatarUri }} style={styles.avatarLargeImage} />
                ) : (
                  <FontAwesome5 name="user-alt" size={36} color="#FFCF00" />
                )}
              </View>
              <TouchableOpacity style={styles.changePhotoButton} onPress={onChangePhoto}>
                <Ionicons name="camera-outline" size={16} color="#000000" />
                <Text style={styles.changePhotoText}>{t('home_profile_photo')}</Text>
              </TouchableOpacity>
            </View>

            {/*
              Card de veículo: mostra apenas o veículo cadastrado na conta
            */}
            <View style={styles.vehicleLimitCard}>
              {vehicle ? (
                <View style={styles.vehicleCard}>
                  <View style={styles.vehicleIconContainer}>
                    <MaterialCommunityIcons
                      name="car-sports"
                      size={24}
                      color="#FFCF00"
                    />
                  </View>

                  <Text style={styles.vehicleName}>
                    {vehicle.brand
                      ? `${vehicle.brand} ${vehicle.model || ''}`.trim()
                      : vehicle.model || 'Veículo'}
                  </Text>
                </View>
              ) : (
                <Text style={styles.noVehicleText}>
                  {t('header_vehicle_none')}
                </Text>
              )}
            </View>

            <Text style={styles.inputLabel}>{t('header_profile_name')}</Text>
            <TextInput
              style={styles.input}
              value={profileForm.full_name}
              onChangeText={(text) => onChangeField('full_name', text)}
              placeholder="Seu nome completo"
            />

            <Text style={styles.inputLabel}>{t('header_profile_email')}</Text>
            <TextInput
              style={styles.input}
              value={profileForm.email}
              onChangeText={(text) => onChangeField('email', text)}
              placeholder="seu@email.com"
              keyboardType="email-address"
              autoCapitalize="none"
            />

            <Text style={styles.inputLabel}>{t('header_profile_phone')}</Text>
            <TextInput
              style={styles.input}
              value={profileForm.phone}
              onChangeText={(text) => onChangeField('phone', text)}
              placeholder="(00) 00000-0000"
              keyboardType="phone-pad"
            />

            {/*
              Endereço de cobrança: mesmos dados pedidos no pagamento com cartão.
              O que for salvo aqui preenche automaticamente a tela de pagamento.
            */}
            <View style={styles.billingHeaderRow}>
              <MaterialCommunityIcons name="map-marker-outline" size={18} color="#555555" />
              <Text style={styles.billingTitle}>Endereço de cobrança</Text>
            </View>
            <Text style={styles.billingHint}>
              Usado para preencher automaticamente os dados do titular no pagamento.
            </Text>

            <View style={styles.row}>
              <View style={[styles.inputGroup, { flex: 0.5, marginRight: 10 }]}>
                <Text style={styles.inputLabel}>CEP</Text>
                <View style={styles.inputButtonContainer}>
                  <TextInput
                    style={styles.inputButtonField}
                    value={billingValue('billing_cep')}
                    onChangeText={(text) => applyBillingField('billing_cep', formatCEP(text))}
                    placeholder="00000-000"
                    keyboardType="numeric"
                    maxLength={9}
                  />
                  <TouchableOpacity
                    style={styles.inputButtonAction}
                    onPress={() => lookupCep({ silent: false })}
                    disabled={cepLoading}
                  >
                    {cepLoading ? (
                      <ActivityIndicator size="small" color="#111111" />
                    ) : (
                      <MaterialCommunityIcons name="magnify" size={20} color="#111111" />
                    )}
                  </TouchableOpacity>
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>UF</Text>
                <TextInput
                  style={styles.input}
                  value={billingValue('billing_state')}
                  onChangeText={(text) => applyBillingField('billing_state', text.toUpperCase().slice(0, 2))}
                  placeholder="SP"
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
                  value={billingValue('billing_street')}
                  onChangeText={(text) => applyBillingField('billing_street', text)}
                  placeholder="Av. Paulista"
                />
              </View>
              <View style={{ width: 90 }}>
                <Text style={styles.inputLabel}>Número</Text>
                <TextInput
                  style={styles.input}
                  value={billingValue('billing_number')}
                  onChangeText={(text) => applyBillingField('billing_number', text)}
                  placeholder="123"
                />
              </View>
            </View>

            <View style={styles.row}>
              <View style={[styles.inputGroup, { flex: 1, marginRight: 10 }]}>
                <Text style={styles.inputLabel}>Bairro</Text>
                <TextInput
                  style={styles.input}
                  value={billingValue('billing_neighborhood')}
                  onChangeText={(text) => applyBillingField('billing_neighborhood', text)}
                  placeholder="Bela Vista"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Cidade</Text>
                <TextInput
                  style={styles.input}
                  value={billingValue('billing_city')}
                  onChangeText={(text) => applyBillingField('billing_city', text)}
                  placeholder="São Paulo"
                />
              </View>
            </View>

            <TouchableOpacity
              style={[styles.saveButton, saving && styles.saveButtonDisabled]}
              onPress={onSave}
              disabled={saving}
            >
              <Text style={styles.saveButtonText}>
                {saving ? t('home_profile_saving') : t('home_profile_save')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.logoutButton} onPress={onLogout}>
              <Ionicons name="log-out-outline" size={18} color="#D32F2F" />
              <Text style={styles.logoutButtonText}>{t('header_logout_cta')}</Text>
            </TouchableOpacity>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end'
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D9D9D9',
    alignSelf: 'center',
    marginBottom: 12
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#000000'
  },
  profileModalCard: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 30,
    maxHeight: '85%'
  },
  planBadgeWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18
  },
  planBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 24,
    ...Platform.select({
      web: {
        boxShadow: '0 2px 6px rgba(0,0,0,0.12)'
      },
      default: {
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 4
      }
    })
  },
  planBadgePremium: {
    backgroundColor: '#1A1A1A'
  },
  planBadgeFree: {
    backgroundColor: '#EDEDED'
  },
  planBadgeIcon: {
    marginRight: 8
  },
  planBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6
  },
  planBadgeTextPremium: {
    color: '#FFCF00'
  },
  planBadgeTextFree: {
    color: '#666'
  },
  expiresText: {
    marginTop: 7,
    fontSize: 12,
    fontWeight: '600',
    color: '#555',
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: 20
  },
  avatarLarge: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#2C2C2C',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden'
  },
  avatarLargeImage: {
    width: 90,
    height: 90,
    borderRadius: 45
  },
  changePhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    backgroundColor: '#F0F0F0',
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 20
  },
  changePhotoText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#000000',
    marginLeft: 6
  },
  vehicleLimitCard: {
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: '#EDEDED',
    borderRadius: 16,
    padding: 12,
    marginBottom: 20
  },
  vehicleLimitInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12
  },
  vehicleLimitTextWrap: {
    marginLeft: 10
  },
  vehicleLimitTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#000000'
  },
  vehicleLimitCount: {
    fontSize: 12,
    color: '#666',
    marginTop: 2
  },
  vehicleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EEEEEE'
  },

  vehicleIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#1A1A1A',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14
  },

  vehicleName: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#000000'
  },
    addVehicleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1A1A1A',
    borderRadius: 10,
    paddingVertical: 10
  },
  addVehicleButtonDisabled: {
    backgroundColor: '#E0E0E0'
  },
  addVehicleButtonText: {
    color: '#FFCF00',
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 6
  },
  noVehicleText: {
    fontSize: 13,
    color: '#666',
    marginTop: 8
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#555555',
    marginBottom: 6,
    marginTop: 14
  },
  input: {
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: '#000000',
    backgroundColor: '#FAFAFA'
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  inputGroup: {
    flex: 1
  },
  billingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 26,
    paddingTop: 18,
    borderTopWidth: 1,
    borderTopColor: '#EDEDED'
  },
  billingTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#000000',
    marginLeft: 6
  },
  billingHint: {
    fontSize: 11,
    color: '#777777',
    marginTop: 4,
    lineHeight: 15
  },
  inputButtonContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 12,
    backgroundColor: '#FAFAFA',
    paddingLeft: 4
  },
  inputButtonField: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 12,
    fontSize: 14,
    color: '#000000'
  },
  inputButtonAction: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center'
  },
  saveButton: {
    backgroundColor: '#FFCF00',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 24
  },
  saveButtonDisabled: {
    opacity: 0.6
  },
  saveButtonText: {
    color: '#000000',
    fontSize: 14,
    fontWeight: '700'
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
    paddingVertical: 12
  },
  logoutButtonText: {
    color: '#D32F2F',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 8
  }
});

export default React.memo(ProfileModal);