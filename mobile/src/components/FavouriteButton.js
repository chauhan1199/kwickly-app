import React, { useState } from 'react';
import { Alert } from 'react-native';
import { Heart } from 'lucide-react-native';
import { TouchableOpacity } from './ui/Touchable';
import { useAuth } from '../context/AuthContext';
import { customerService } from '../services/customerService';

const RED = '#EF4444';

/** Heart that saves a worker, so that the customer finds and books the same one again */
const FavouriteButton = ({ workerId, size = 20, color = '#94A3B8', style, onChanged }) => {
  const { user, fetchUser } = useAuth();
  const [pending, setPending] = useState(null); // shown at once, while the server is still saving
  const saved = (user?.favouriteWorkers || []).some((id) => String(id) === String(workerId));
  const on = pending ?? saved;
  if (!workerId) return null;

  const toggle = async () => {
    if (pending !== null) return;
    setPending(!saved);
    try {
      await (saved ? customerService.removeFavourite(workerId) : customerService.addFavourite(workerId));
      await fetchUser();
      onChanged?.(!saved);
    } catch (e) {
      Alert.alert('Could not save', e?.response?.data?.message || 'Please check your connection and try again.');
    } finally {
      setPending(null);
    }
  };

  return (
    <TouchableOpacity
      style={style}
      onPress={toggle}
      activeOpacity={0.7}
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={on ? 'Remove from favourites' : 'Save to favourites'}
    >
      <Heart size={size} color={on ? RED : color} fill={on ? RED : 'none'} />
    </TouchableOpacity>
  );
};

export default FavouriteButton;
