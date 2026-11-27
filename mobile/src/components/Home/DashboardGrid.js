import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialCommunityIcons, FontAwesome5, Ionicons, MaterialIcons } from '@expo/vector-icons';

// Recebe callbacks já resolvidos pela tela pai (que sabe se o usuário é premium ou não)
const DashboardGrid = ({
  onPressOBD,
  onPressTravelPlanning,
  onPressVehicleEditScreen,
  onPressMaintenanceTips,
  OBDHistory,
  onPressTripHistory,
  onPressCompatibility,
  isPremium = false,
  premiumFeatureKeys = ['OBD', 'TravelPlanning', 'OBDHistory'],
}) => {
  const isLocked = (key) => !isPremium && premiumFeatureKeys.includes(key);

  const renderLockBadge = () => (
    <View style={styles.lockBadge}>
      <MaterialCommunityIcons name="lock-outline" size={12} color="#FFCF00" />
      <Text style={styles.lockBadgeText}>PREMIUM</Text>
    </View>
  );

  return (
    <View style={styles.buttonGrid}>
      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.gridButton, isLocked('OBD') && styles.gridButtonLocked]}
          onPress={onPressOBD}
          activeOpacity={0.8}
        >
          {isLocked('OBD') && renderLockBadge()}
          <View style={[styles.iconCircle, isLocked('OBD') && styles.iconCircleLocked]}>
            <MaterialCommunityIcons
              name={isLocked('OBD') ? 'engine-off' : 'engine'}
              size={50}
              color={isLocked('OBD') ? '#BBB' : '#FFCF00'}
            />
          </View>
          <Text style={styles.gridButtonTitle}>OBD</Text>
          <Text style={styles.gridButtonSub}>Diagnóstico de Bordo</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.gridButton, isLocked('TravelPlanning') && styles.gridButtonLocked]}
          onPress={onPressTravelPlanning}
          activeOpacity={0.8}
        >
          {isLocked('TravelPlanning') && renderLockBadge()}
          <View style={[styles.iconCircle, isLocked('TravelPlanning') && styles.iconCircleLocked]}>
            <FontAwesome5
              name={isLocked('TravelPlanning') ? 'route' : 'route'}
              size={45}
              color={isLocked('TravelPlanning') ? '#BBB' : '#FFCF00'}
              solid={!isLocked('TravelPlanning')}
            />
          </View>
          <Text style={styles.gridButtonTitle}>Planeje sua viagem</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.row}>
        <TouchableOpacity style={styles.gridButton} onPress={onPressVehicleEditScreen}>
          <View style={styles.iconCircle}>
            <MaterialCommunityIcons name="car-info" size={50} color="#FFCF00" />
          </View>
          <Text style={styles.gridButtonTitle}>Gerenciamento de Veículos</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.gridButton, isLocked('MaintenanceTips') && styles.gridButtonLocked]}
          onPress={onPressMaintenanceTips}
          activeOpacity={0.8}
        >
          {isLocked('MaintenanceTips') && renderLockBadge()}
          <View style={[styles.iconCircle, isLocked('MaintenanceTips') && styles.iconCircleLocked]}>
            <FontAwesome5
              name="tools"
              size={45}
              color={isLocked('MaintenanceTips') ? '#BBB' : '#FFCF00'}
            />
          </View>
          <Text style={styles.gridButtonTitle}>Dicas de manutenção</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.row}>
        <TouchableOpacity
          style={[styles.gridButton, isLocked('OBDHistory') && styles.gridButtonLocked]}
          onPress={OBDHistory}
          activeOpacity={0.8}
        >
          {isLocked('OBDHistory') && renderLockBadge()}
          <View style={[styles.iconCircle, isLocked('OBDHistory') && styles.iconCircleLocked]}>
            <MaterialIcons
              name="settings-input-component"
              size={50}
              color={isLocked('OBDHistory') ? '#BBB' : '#FFCF00'}
            />
          </View>
          <Text style={styles.gridButtonTitle}>Informações OBD</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.gridButton} onPress={onPressTripHistory}>
          <View style={styles.iconCircle}>
            <Ionicons name="time-outline" size={50} color="#FFCF00" />
          </View>
          <Text style={styles.gridButtonTitle}>Histórico</Text>
          <Text style={styles.gridButtonSub}>Relatório de Viagens</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.row}>
        <TouchableOpacity style={styles.gridButtonFull} onPress={onPressCompatibility}>
          <View style={styles.fullButtonContent}>
            <View style={styles.iconCircle}>
              <MaterialCommunityIcons name="car-search" size={44} color="#FFCF00" />
            </View>
            <View style={styles.fullButtonTextContainer}>
              <Text style={styles.gridButtonTitleFull}>Compatibilidade com OBD</Text>
              <Text style={styles.gridButtonSubFull}>Verifique se seu veículo é compatível</Text>
            </View>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={26} color="#FFCF00" />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  buttonGrid: {
    width: '100%',
    marginTop: 30
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20
  },
  gridButton: {
    backgroundColor: '#2C2C2C',
    width: '48%',
    borderRadius: 20,
    padding: 15,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 140
  },
  iconCircle: {
    marginBottom: 10
  },
  gridButtonTitle: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: 'bold',
    textAlign: 'center'
  },
  gridButtonSub: {
    color: '#ffffff',
    fontSize: 10,
    textAlign: 'center',
    marginTop: 2
  },
  gridButtonFull: {
    backgroundColor: '#2C2C2C',
    width: '100%',
    borderRadius: 20,
    paddingVertical: 18,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  fullButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1
  },
  fullButtonTextContainer: {
    marginLeft: 12,
    flex: 1
  },
  gridButtonTitleFull: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: 'bold'
  },
  gridButtonSubFull: {
    color: '#cccccc',
    fontSize: 11,
    marginTop: 2
  },
  gridButtonLocked: {
    backgroundColor: '#2C2C2C',
    borderWidth: 1,
    borderColor: '#FFCF00',
  },
  iconCircleLocked: {
    opacity: 0.8,
  },
  lockBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFCF00',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 8,
    zIndex: 2,
  },
  lockBadgeText: {
    marginLeft: 3,
    fontSize: 9,
    fontWeight: '800',
    color: '#000000',
    letterSpacing: 0.3,
  },
});

export default React.memo(DashboardGrid);