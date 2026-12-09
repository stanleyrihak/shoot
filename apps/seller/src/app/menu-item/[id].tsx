import { type MenuItem, type MenuSection, MENU_SECTIONS, parsePriceInput } from '@shoot/shared';
import { Button, Chip, Icon, Radius, TextField, ThemedText, ThemedView, useTheme } from '@shoot/ui';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { uploadMenuPhoto } from '@/data/api';
import { useMenu } from '@/data/queries';
import { useCreateMenuItem, useDeleteMenuItem, useUpdateMenuItem } from '@/data/use-menu-item';

const GUTTER = 24;

const SECTION_LABELS: Record<MenuSection, string> = {
  coffee: 'Coffee',
  tea: 'Tea',
  pastry: 'Pastries',
  lunch: 'Lunch',
};

/** "4,20" for 420: how the price field starts. It takes "4.20" too. */
function priceText(cents: number) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

/**
 * Add an item (`/menu-item/new`) or edit one: name, price, section, description and an
 * optional photo. Editing also offers Delete.
 */
export default function MenuItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const menu = useMenu();
  if (id === 'new') return <ItemForm />;

  const item = menu.data?.find((candidate) => candidate.id === id);
  if (!item) return null;
  // Keyed by the item, so the fields start from its saved values.
  return <ItemForm key={item.id} item={item} />;
}

/** The photo the form shows: the saved one (a URL), or a new pick (local file + base64). */
type Photo = { uri: string; base64?: string } | null;

function ItemForm({ item }: { item?: MenuItem }) {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const create = useCreateMenuItem();
  // Hooks can't be called conditionally, so a new item gets an id nobody has.
  const update = useUpdateMenuItem(item?.id ?? 'new');
  const remove = useDeleteMenuItem(item?.id ?? 'new');

  const [name, setName] = useState(item?.name ?? '');
  const [price, setPrice] = useState(item ? priceText(item.priceCents) : '');
  const [section, setSection] = useState<MenuSection>(item?.section ?? 'coffee');
  const [description, setDescription] = useState(item?.description ?? '');
  const [photo, setPhoto] = useState<Photo>(item?.image ? { uri: item.image } : null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const priceCents = parsePriceInput(price);
  const canSave = name.trim() !== '' && priceCents !== null;
  const saving = uploading || create.isPending || update.isPending;

  async function pick(from: 'camera' | 'library') {
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      // Small enough to upload fast; the menu shows it as a thumbnail.
      quality: 0.6,
      base64: true,
    };
    if (from === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError('Shoot can’t use the camera. You can allow it in Settings.');
        return;
      }
    }
    const result =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    const asset = result.assets?.[0];
    if (!result.canceled && asset?.base64) {
      setPhoto({ uri: asset.uri, base64: asset.base64 });
      setError(null);
    }
  }

  async function save() {
    if (!canSave || priceCents === null) return;
    setError(null);
    try {
      // A new photo is uploaded first; the item then points to it.
      let image: string | null | undefined;
      if (photo?.base64) {
        setUploading(true);
        image = await uploadMenuPhoto(photo.base64);
      } else if (!photo && item?.image) {
        image = null;
      }
      setUploading(false);

      const fields = { name: name.trim(), priceCents, section, description: description.trim() };
      if (item) {
        await update.mutateAsync({ ...fields, ...(image !== undefined ? { image } : {}) });
      } else {
        await create.mutateAsync({ ...fields, ...(image ? { image } : {}) });
      }
      router.back();
    } catch {
      setUploading(false);
      setError('It didn’t save. Check the connection and try again.');
    }
  }

  function confirmDelete() {
    if (!item) return;
    Alert.alert(`Delete ${item.name}?`, 'Customers won’t see it any more. Past orders keep it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          remove.mutate(undefined, {
            onSuccess: () => router.back(),
            onError: () => setError('It wasn’t deleted. Check the connection and try again.'),
          }),
      },
    ]);
  }

  return (
    <ThemedView style={{ flex: 1 }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingTop: insets.top + 8,
            paddingHorizontal: GUTTER,
            paddingBottom: insets.bottom + 24,
            gap: 12,
          }}
        >
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Back to the menu"
            hitSlop={12}
            style={{ alignSelf: 'flex-start', paddingVertical: 8 }}
          >
            <Icon name="back" />
          </Pressable>
          <ThemedText type="headlineLarge" accessibilityRole="header">
            {item ? 'Edit item' : 'New item'}
          </ThemedText>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 8 }}>
            <View
              style={{
                width: 96,
                height: 96,
                borderRadius: Radius.card,
                backgroundColor: theme.surface2,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              {photo ? (
                <Image
                  source={photo.uri}
                  contentFit="cover"
                  accessibilityLabel="The item’s photo"
                  style={{ width: '100%', height: '100%' }}
                />
              ) : (
                <Icon name="camera" color="ink2" />
              )}
            </View>
            <View style={{ flex: 1, alignItems: 'flex-start' }}>
              <Button variant="text" onPress={() => pick('camera')}>
                {'Take a photo'}
              </Button>
              <Button variant="text" onPress={() => pick('library')}>
                {'Choose a photo'}
              </Button>
              {photo && (
                <Button variant="text" onPress={() => setPhoto(null)}>
                  {'Remove photo'}
                </Button>
              )}
            </View>
          </View>

          <ThemedText type="label" color="ink2" style={{ marginTop: 8 }}>
            {'Name'}
          </ThemedText>
          <TextField
            value={name}
            onChangeText={setName}
            maxLength={40}
            placeholder="Flat white"
            accessibilityLabel="Name"
          />

          <ThemedText type="label" color="ink2" style={{ marginTop: 4 }}>
            {'Price in euros'}
          </ThemedText>
          <TextField
            value={price}
            onChangeText={setPrice}
            keyboardType="decimal-pad"
            placeholder="3,50"
            accessibilityLabel="Price in euros"
          />
          {price !== '' && priceCents === null && (
            <ThemedText type="caption" color="error">
              {'Type a price like 3,50.'}
            </ThemedText>
          )}

          <ThemedText type="label" color="ink2" style={{ marginTop: 4 }}>
            {'Section'}
          </ThemedText>
          <View
            accessibilityRole="radiogroup"
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
          >
            {MENU_SECTIONS.map((option) => (
              <Chip
                key={option}
                role="radio"
                label={SECTION_LABELS[option]}
                selected={option === section}
                onPress={() => setSection(option)}
              />
            ))}
          </View>

          <ThemedText type="label" color="ink2" style={{ marginTop: 4 }}>
            {'Description'}
          </ThemedText>
          <TextField
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={200}
            placeholder="What’s in it, in a sentence"
            accessibilityLabel="Description"
            style={{ minHeight: 88, paddingTop: 14, textAlignVertical: 'top' }}
          />

          {error && (
            <ThemedText color="error" accessibilityRole="alert">
              {error}
            </ThemedText>
          )}

          <Button disabled={!canSave} loading={saving} onPress={save} style={{ marginTop: 8 }}>
            {item ? 'Save' : 'Add to menu'}
          </Button>
          {item && (
            <Button variant="text" onPress={confirmDelete} disabled={saving || remove.isPending}>
              {'Delete item'}
            </Button>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}
