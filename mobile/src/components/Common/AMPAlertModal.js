import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Platform,
  Modal,
  ActivityIndicator,
  Image,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLanguage } from '../../contexts/LanguageContext';

/**
 * AMPAlertModal
 * 
 * Props:
 * - visible: boolean
 * - type: 'success' | 'error' | 'info' | 'warning' | 'confirm'
 * - title: string
 * - message: string
 * - confirmButtonText: string (default 'Ok')
 * - cancelButtonText: string (default 'Cancelar')
 * - onConfirm: function
 * - onCancel: function
 * - isLoading: boolean (optional, for actions like saving)
 */
const AMPAlertModal = ({
  visible,
  type = 'info',
  title,
  message,
  confirmButtonText,
  cancelButtonText,
  onConfirm,
  onCancel,
  isLoading = false,
}) => {
  const { t } = useLanguage();
  if (!visible) return null;
  const hasLongMessage = String(message || '').length > 140 || String(message || '').includes('\n');

  const getStyleByType = () => {
    switch (type) {
      case 'success':
        return {
          color: '#22C55E',
          icon: 'check-circle',
          isSuccess: true,
        };
      case 'error':
        return {
          color: '#FF4444',
          icon: 'alert-circle',
          isSuccess: false,
        };
      case 'warning':
        return {
          color: '#FF9800',
          icon: 'alert',
          isSuccess: false,
        };
      case 'confirm':
        return {
          color: '#3B82F6',
          icon: 'alert-circle',
          isSuccess: false,
        };
      default: // info
        return {
          color: '#3B82F6',
          icon: 'information',
          isSuccess: false,
        };
    }
  };

  const { color, icon, isSuccess } = getStyleByType();

  const resolveButtonLabel = (label, fallbackKey) => {
    if (label !== undefined && label !== null) {
      const lower = String(label).toLowerCase().trim();
      const map = {
        'ok': 'ok',
        'okay': 'ok',
        'confirmar': 'confirm',
        'confirm': 'confirm',
        'cancelar': 'cancel',
        'cancel': 'cancel',
        'salvar': 'save',
        'save': 'save',
        'fechar': 'close',
        'close': 'close',
        'excluir': 'delete',
        'delete': 'delete',
        'editar': 'edit',
        'edit': 'edit',
      };
      const key = map[lower];
      return key ? t(key) : label;
    }
    return t(fallbackKey);
  };

  const finalCancelLabel = resolveButtonLabel(cancelButtonText, 'cancel');
  const finalConfirmLabel = resolveButtonLabel(confirmButtonText, (type === 'confirm' ? 'confirm' : 'ok'));

  const handleClose = () => {
    if (isLoading) return;
    if (onCancel) return onCancel();
    if (onConfirm) return onConfirm();
  };

  return (
    <Modal
      animationType="fade"
      transparent
      visible={visible}
      onRequestClose={handleClose}
    >
      <View style={styles.modalOverlay}>
        <TouchableOpacity style={styles.dismissLayer} activeOpacity={1} onPress={handleClose} />
        <View style={styles.modalContent}>
          <TouchableOpacity style={styles.closeButton} onPress={handleClose} activeOpacity={0.8}>
            <MaterialCommunityIcons name="close" size={22} color="#111" />
          </TouchableOpacity>

          <View style={styles.headerBlock}>
            <Image
              source={require('../../assets/logo.png')}
              style={[styles.logo, isSuccess && styles.logoSuccess]}
              resizeMode="contain"
            />

            {isSuccess ? (
              <View style={styles.successContainer}>
                <MaterialCommunityIcons
                  name={icon}
                  size={30}
                  color={color}
                  style={styles.iconSide}
                />
                <Text style={[styles.modalTitle, styles.successTitle]}>{title}</Text>
              </View>
            ) : (
              <>
                <MaterialCommunityIcons
                  name={icon}
                  size={56}
                  color={color}
                  style={styles.icon}
                />
                <Text style={styles.modalTitle}>{title}</Text>
              </>
            )}
          </View>

          {message ? (
            <ScrollView
              style={styles.messageScroll}
              contentContainerStyle={styles.messageContent}
              showsVerticalScrollIndicator={true}
              bounces={false}
            >
              <Text style={[styles.modalText, hasLongMessage && styles.modalTextLong]}>{message}</Text>
            </ScrollView>
          ) : null}

          {type === 'confirm' ? (
            <View style={styles.buttonsContainer}>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={onCancel}
                activeOpacity={0.8}
              >
                <Text style={styles.cancelButtonText}>{finalCancelLabel}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmButton, { backgroundColor: color }]}
                onPress={onConfirm}
                disabled={isLoading}
                activeOpacity={0.8}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.confirmButtonText}>{finalConfirmLabel}</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.confirmButton, { backgroundColor: color }]}
              onPress={onConfirm}
              disabled={isLoading}
              activeOpacity={0.8}
            >
              {isLoading ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.confirmButtonText}>{finalConfirmLabel}</Text>
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  dismissLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  modalContent: {
    backgroundColor: '#fff',
    borderRadius: 24,
    paddingTop: 22,
    paddingBottom: 18,
    paddingHorizontal: 22,
    alignItems: 'stretch',
    width: '100%',
    maxHeight: '82%',
    ...Platform.select({
      web: {
        maxWidth: 440,
      },
      default: {
        maxWidth: 420,
      }
    }),
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 5,
    zIndex: 1,
  },
  closeButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.04)',
    zIndex: 2,
  },
  headerBlock: {
    alignItems: 'center',
    paddingTop: 6,
  },
  logo: {
    width: 100,
    height: 40,
    marginBottom: 16,
  },
  logoSuccess: {
    width: 140,
    height: 56,
  },
  icon: {
    marginBottom: 15,
  },
  successContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  iconSide: {
    marginRight: 10,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#000',
    marginBottom: 6,
    textAlign: 'center',
  },
  successTitle: {
    marginBottom: 0,
  },
  modalText: {
    fontSize: 14,
    color: '#4B5563',
    textAlign: 'center',
    lineHeight: 21,
  },
  modalTextLong: {
    textAlign: 'left',
  },
  messageScroll: {
    width: '100%',
    maxHeight: Platform.select({ web: 320, default: 280 }),
    minHeight: 0,
    marginBottom: 18,
    flexGrow: 0,
  },
  messageContent: {
    paddingHorizontal: 4,
    paddingBottom: 4,
  },
  buttonsContainer: {
    flexDirection: 'row',
    gap: 15,
    width: '100%',
  },
  confirmButton: {
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
  },
  confirmButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  cancelButton: {
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E5E7EB',
    flex: 1,
  },
  cancelButtonText: {
    color: '#374151',
    fontSize: 16,
    fontWeight: '700',
  },
});

export default AMPAlertModal;
