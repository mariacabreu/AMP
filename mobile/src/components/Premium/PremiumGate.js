import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons, FontAwesome5 } from '@expo/vector-icons';

const PremiumGate = ({
  featureTitle = 'Recurso Premium',
  featureSubtitle = 'Desbloqueie esta funcionalidade com um plano Premium.',
  featureIcon = 'lock-outline',
  iconColor = '#FFCF00',
  navigation,
  loggedUser,
  planParams,
  ctaLabel = 'Ver planos Premium',
  backLabel = 'Voltar',
  showBackButton = true,
  onBack,
  featureBullets,
}) => {
  const goToSubscribe = () => {
    if (navigation && loggedUser) {
      navigation.navigate('PremiumPlan', {
        user: loggedUser,
        fromFeature: featureTitle,
        ...(planParams || {}),
      });
    }
  };

  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (navigation) {
      navigation.goBack();
    }
  };

  const bullets = Array.isArray(featureBullets) && featureBullets.length > 0
    ? featureBullets
    : [
      'Diagnósticos inteligentes com IA preventiva',
      'Planejamento completo de viagens',
      'Histórico detalhado de códigos OBD',
      'Suporte prioritário',
    ];

  return (
    <View style={styles.overlay}>
      <View style={styles.card}>
        <View style={styles.iconCrown}>
          <MaterialCommunityIcons name="crown" size={48} color="#FFCF00" />
        </View>

        <View style={styles.featureRow}>
          <View style={styles.featureIconBox}>
            {featureIcon.startsWith('fa:') ? (
              <FontAwesome5
                name={featureIcon.replace(/^fa:/, '')}
                size={22}
                color={iconColor}
              />
            ) : (
              <MaterialCommunityIcons
                name={featureIcon}
                size={26}
                color={iconColor}
              />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>{featureTitle}</Text>
            <Text style={styles.featureSubtitle}>{featureSubtitle}</Text>
          </View>
        </View>

        <View style={styles.divider} />

        <Text style={styles.includeTitle}>O que está incluso no Premium:</Text>
        <View style={styles.bulletList}>
          {bullets.map((b, i) => (
            <View key={i} style={styles.bulletRow}>
              <MaterialCommunityIcons name="check-circle" size={18} color="#4CAF50" />
              <Text style={styles.bulletText}>{b}</Text>
            </View>
          ))}
        </View>

        <View style={styles.priceRow}>
          <Text style={styles.priceLabel}>A partir de</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
            <Text style={styles.priceBig}>R$ 14,90</Text>
            <Text style={styles.pricePeriod}>/mês</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.ctaButton} onPress={goToSubscribe} activeOpacity={0.85}>
          <MaterialCommunityIcons name="crown-outline" size={20} color="#000" style={{ marginRight: 8 }} />
          <Text style={styles.ctaButtonText}>{ctaLabel}</Text>
        </TouchableOpacity>

        {showBackButton && (
          <TouchableOpacity style={styles.backButton} onPress={handleBack} activeOpacity={0.6}>
            <MaterialCommunityIcons name="arrow-left" size={18} color="#888" style={{ marginRight: 6 }} />
            <Text style={styles.backButtonText}>{backLabel}</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    zIndex: 999,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    paddingHorizontal: 22,
    paddingTop: 30,
    paddingBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 10,
  },
  iconCrown: {
    alignSelf: 'center',
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#FFFBEB',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -70,
    marginBottom: 16,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  featureIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#FFF8E1',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  featureTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#111',
  },
  featureSubtitle: {
    fontSize: 12,
    color: '#777',
    marginTop: 2,
    lineHeight: 16,
  },
  divider: {
    height: 1,
    backgroundColor: '#F0F0F0',
    marginVertical: 14,
  },
  includeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#555',
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  bulletList: {
    marginBottom: 16,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
  },
  bulletText: {
    marginLeft: 10,
    fontSize: 13,
    color: '#333',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: '#FAFAFA',
    borderRadius: 12,
  },
  priceLabel: {
    fontSize: 12,
    color: '#888',
    fontWeight: '600',
  },
  priceBig: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111',
  },
  pricePeriod: {
    fontSize: 12,
    color: '#888',
    marginLeft: 4,
  },
  ctaButton: {
    backgroundColor: '#FFCF00',
    paddingVertical: 14,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#000000',
  },
  backButton: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  backButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#888888',
  },
});

export default React.memo(PremiumGate);
