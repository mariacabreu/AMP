import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Modal,
  Platform,
  Pressable,
  Image
} from 'react-native';
import { MaterialIcons, FontAwesome5, Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import BottomNav from '../components/NavBar/BottomNav';
import AMPAlertModal from '../components/Common/AMPAlertModal';

const STORAGE_KEY = 'trip_history';

// Metadados visuais dos 4 níveis de "Status do Veículo Para Viagem" (definidos pela IA)
const TRIP_STATUS_META = {
  green: { bg: '#E8F5E9', color: '#4CAF50', icon: 'check-circle', label: 'Viagem em segurança' },
  orange: { bg: '#FFF3E0', color: '#F5B301', icon: 'warning', label: 'Viagem em alerta' },
  red: { bg: '#FFEBEE', color: '#F44336', icon: 'error', label: 'Viagem de risco' },
  black: { bg: '#1A1A1A', color: '#FFFFFF', icon: 'report', label: 'Viagem deve ser reconsiderada' },
  default: { bg: '#F5F5F5', color: '#666666', icon: 'directions-car', label: 'Estado do veículo' },
};

const TripHistoryScreen = ({ navigation, route }) => {
  const loggedUser = route.params?.user;
  const [trips, setTrips] = useState([]);
  const [selectedTrip, setSelectedTrip] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [tripToDelete, setTripToDelete] = useState(null);

  // Carregar viagens do AsyncStorage ao montar a tela
  useEffect(() => {
    loadTrips();
  }, []);

  // Adicionar nova viagem se chegar via params
  useEffect(() => {
    if (route.params?.newTrip) {
      addTrip(route.params.newTrip);
    }
  }, [route.params?.newTrip]);

  const loadTrips = async () => {
    try {
      const storedTrips = await AsyncStorage.getItem(STORAGE_KEY);
      if (storedTrips) {
        setTrips(JSON.parse(storedTrips));
      }
    } catch (error) {
      console.error('Erro ao carregar viagens:', error);
    }
  };

  const saveTrips = async (newTrips) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newTrips));
      setTrips(newTrips);
    } catch (error) {
      console.error('Erro ao salvar viagens:', error);
    }
  };

  const addTrip = async (newTrip) => {
    try {
      // Primeiro carrega as viagens atuais do storage
      const storedTrips = await AsyncStorage.getItem(STORAGE_KEY);
      let currentTrips = storedTrips ? JSON.parse(storedTrips) : [];
      
      // Verifica se a viagem já existe
      const exists = currentTrips.some(trip => trip.id === newTrip.id);
      if (!exists) {
        currentTrips = [newTrip, ...currentTrips];
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(currentTrips));
        setTrips(currentTrips);
      }
    } catch (error) {
      console.error('Erro ao adicionar viagem:', error);
    }
  };

  // Função para abrir o modal com detalhes da viagem
  const handleTripPress = (trip) => {
    setSelectedTrip(trip);
    setModalVisible(true);
  };

  // Função para excluir uma viagem
  const handleDeleteTrip = (tripId, event) => {
    // Parar a propagação para não abrir o modal de detalhes
    event.stopPropagation();
    setTripToDelete(tripId);
    setDeleteModalVisible(true);
  };

  const confirmDeleteTrip = () => {
    if (tripToDelete) {
      const updatedTrips = trips.filter(trip => trip.id !== tripToDelete);
      saveTrips(updatedTrips);
    }
    setDeleteModalVisible(false);
    setTripToDelete(null);
  };

  return (
    <View style={styles.container}>
      {/* Header Fixo */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="#000" />
        </TouchableOpacity>
        <View style={styles.logoContainer} pointerEvents="none">
          <Image
            source={require('../assets/logo.png')}
            style={styles.headerLogo}
            resizeMode="contain"
          />
          <Text style={styles.headerTitle}>RELATÓRIOS DE VIAGEM</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={true}
      >
        {trips.length === 0 ? (
          <View style={styles.emptyContainer}>
            <FontAwesome5 name="route" size={60} color="#D9D9D9" />
            <Text style={styles.emptyText}>Nenhuma viagem registrada</Text>
          </View>
        ) : (
          trips.map((trip) => (
            <TouchableOpacity
              key={trip.id}
              style={styles.tripCard}
              onPress={() => handleTripPress(trip)}
            >
              <View style={styles.tripHeader}>
                <Text style={styles.tripDate}>{trip.date}</Text>
                <View style={styles.headerActions}>
                  <TouchableOpacity 
                    onPress={(e) => handleDeleteTrip(trip.id, e)}
                    style={styles.deleteButton}
                  >
                    <MaterialIcons name="delete" size={22} color="#D32F2F" />
                  </TouchableOpacity>
                  <MaterialIcons name="keyboard-arrow-right" size={24} color="#666" />
                </View>
              </View>
              
              <View style={styles.routeContainer}>
                <View style={styles.routeLine}>
                  <MaterialIcons name="my-location" size={20} color="#4CAF50" />
                  <Text style={styles.routeText} numberOfLines={2}>
                    {trip.startLocation}
                  </Text>
                </View>
                
                <View style={styles.routeLine}>
                  <MaterialIcons name="location-on" size={20} color="#FF5722" />
                  <Text style={styles.routeText} numberOfLines={2}>
                    {trip.endLocation}
                  </Text>
                </View>
              </View>

              <View style={styles.tripInfoRow}>
                <View style={styles.infoItem}>
                  <MaterialIcons name="straighten" size={16} color="#FFCF00" />
                  <Text style={styles.infoText}>{trip.distance}</Text>
                </View>
                <View style={styles.infoItem}>
                  <MaterialIcons name="timer" size={16} color="#FFCF00" />
                  <Text style={styles.infoText}>{trip.duration}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))
        )}

        <View style={styles.emptySpace} />
      </ScrollView>

      {/* Modal com detalhes da viagem */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setModalVisible(false)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHandle} />
            
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Detalhes da Viagem</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <MaterialIcons name="close" size={26} color="#000" />
              </TouchableOpacity>
            </View>

            {selectedTrip && (
              <ScrollView style={styles.modalContent}>
                <Text style={styles.detailDate}>{selectedTrip.date}</Text>
                
                <View style={styles.detailSection}>
                  <Text style={styles.sectionTitle}>Rota</Text>
                  <View style={styles.detailRoute}>
                    <View style={styles.detailRouteItem}>
                      <MaterialIcons name="my-location" size={20} color="#4CAF50" />
                      <Text style={styles.detailRouteText}>{selectedTrip.startLocation}</Text>
                    </View>
                    <View style={styles.detailRouteItem}>
                      <MaterialIcons name="location-on" size={20} color="#FF5722" />
                      <Text style={styles.detailRouteText}>{selectedTrip.endLocation}</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.sectionTitle}>Dados da Viagem</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Distância:</Text>
                    <Text style={styles.detailValue}>{selectedTrip.distance}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Duração estimada:</Text>
                    <Text style={styles.detailValue}>{selectedTrip.duration}</Text>
                  </View>
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.sectionTitle}>Status do Veículo Para Viagem</Text>
                  {(() => {
                    const meta = TRIP_STATUS_META[selectedTrip.statusLevel] || TRIP_STATUS_META.default;
                    const statusLabel = selectedTrip.statusLevel
                      ? meta.label
                      : (selectedTrip.vehicleStatus || meta.label);
                    return (
                      <>
                        <View style={[styles.statusBox, { backgroundColor: meta.bg }]}>
                          <MaterialIcons name={meta.icon} size={20} color={meta.color} />
                          <Text style={[styles.statusText, { color: meta.color }]}>{statusLabel}</Text>
                        </View>
                        {!!selectedTrip.statusSummary && (
                          <Text style={styles.statusSummary}>{selectedTrip.statusSummary}</Text>
                        )}
                      </>
                    );
                  })()}
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.sectionTitle}>Manutenção Recomendada</Text>
                  {selectedTrip.maintenanceItems.map((item, index) => (
                    <View key={index} style={styles.maintenanceItem}>
                      <Text style={styles.maintenanceText}>{item}</Text>
                    </View>
                  ))}
                </View>
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <BottomNav navigation={navigation} user={loggedUser} activeScreen="Home" />
      
      <AMPAlertModal
        visible={deleteModalVisible}
        type="confirm"
        title="Excluir Viagem"
        message="Tem certeza que deseja excluir essa viagem do histórico?"
        confirmButtonText="Excluir"
        cancelButtonText="Cancelar"
        onConfirm={confirmDeleteTrip}
        onCancel={() => {
          setDeleteModalVisible(false);
          setTripToDelete(null);
        }}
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
        overflow: 'hidden'
      },
      default: {
        flex: 1
      }
    })
  },
  header: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 40,
    paddingBottom: 16,
    backgroundColor: '#fff',
  },
  backButton: {
    width: 40,
    zIndex: 2,
    alignSelf: 'flex-start',
  },
  logoContainer: {
    position: 'absolute',
    top: 40,
    bottom: 16,
    left: 0,
    right: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerLogo: {
    width: 120,
    height: 60,
  },
  headerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000',
    marginTop: 6,
    letterSpacing: 0.5,
  },
  scrollView: {
    flex: 1,
    ...Platform.select({
      web: {
        overflowY: 'scroll'
      }
    })
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 100
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 100
  },
  emptyText: {
    fontSize: 16,
    color: '#999',
    marginTop: 20
  },
  tripCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 15,
    padding: 20,
    marginBottom: 15,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3
  },
  tripHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  deleteButton: {
    padding: 4
  },
  tripDate: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFCF00'
  },
  routeContainer: {
    marginBottom: 12
  },
  routeLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 8
  },
  routeText: {
    flex: 1,
    marginLeft: 8,
    fontSize: 14,
    color: '#333',
    lineHeight: 20
  },
  tripInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
    paddingTop: 12
  },
  infoItem: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  infoText: {
    marginLeft: 6,
    fontSize: 13,
    fontWeight: '600',
    color: '#333'
  },
  emptySpace: {
    height: 100
  },
  // Modal styles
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
  modalCard: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 30,
    maxHeight: '85%'
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#000000'
  },
  modalContent: {
    flexGrow: 1
  },
  detailDate: {
    fontSize: 14,
    color: '#FFCF00',
    fontWeight: '700',
    marginBottom: 20
  },
  detailSection: {
    marginBottom: 24
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#000',
    marginBottom: 12
  },
  detailRoute: {
    marginBottom: 8
  },
  detailRouteItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12
  },
  detailRouteText: {
    flex: 1,
    marginLeft: 8,
    fontSize: 14,
    color: '#333',
    lineHeight: 20
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8
  },
  detailLabel: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500'
  },
  detailValue: {
    fontSize: 14,
    color: '#000',
    fontWeight: '700'
  },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    padding: 12,
    borderRadius: 10
  },
  statusText: {
    marginLeft: 8,
    fontSize: 14,
    color: '#4CAF50',
    fontWeight: '600'
  },
  statusSummary: {
    marginTop: 8,
    fontSize: 13,
    color: '#444',
    lineHeight: 19
  },
  maintenanceItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FAFAFA',
    padding: 12,
    borderRadius: 10,
    marginBottom: 8
  },
  maintenanceText: {
    flex: 1,
    fontSize: 14,
    color: '#333',
    lineHeight: 20
  }
});

export default TripHistoryScreen;