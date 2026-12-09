import { ApiError, type MenuItem, type MenuSection, parsePriceInput } from '@shoot/shared';
import { Button, Icon, Radius, ThemedText, useTheme } from '@shoot/ui';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';

import { Chip } from '@/components/chip';
import { FormPage } from '@/components/form-page';
import { LabeledField } from '@/components/labeled-field';
import { useMenu } from '@/data/queries';
import {
  useCreateMenuItem,
  useDeleteMenuItem,
  useMenuItemPhoto,
  useUpdateMenuItem,
} from '@/data/use-menu-item';

const SECTIONS: { section: MenuSection; label: string }[] = [
  { section: 'coffee', label: 'Coffee' },
  { section: 'tea', label: 'Tea' },
  { section: 'pastry', label: 'Pastries' },
  { section: 'lunch', label: 'Lunch' },
];

/** "4.20" for 420: how the price field starts. */
function priceText(cents: number) {
  return (cents / 100).toFixed(2);
}

/** What went wrong, for people: the server's own words for a bad field. */
function errorText(error: unknown) {
  return error instanceof ApiError && error.status === 400
    ? error.message
    : 'It didn’t save. Check the connection and try again.';
}

/**
 * One menu item: a new one (`/menu-item/new`) or an existing one to change. Its name, section,
 * price, description and photo, and deleting it. Orders already placed keep what they had.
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

function ItemForm({ item }: { item?: MenuItem }) {
  const update = useUpdateMenuItem(item?.id ?? '');
  const create = useCreateMenuItem();
  const remove = useDeleteMenuItem();
  const [name, setName] = useState(item?.name ?? '');
  const [section, setSection] = useState<MenuSection | null>(item?.section ?? null);
  const [price, setPrice] = useState(item ? priceText(item.priceCents) : '');
  const [description, setDescription] = useState(item?.description ?? '');

  const priceCents = parsePriceInput(price);
  const canSave = name.trim().length > 0 && section !== null && priceCents !== null;
  const saving = update.isPending || create.isPending;
  const failed = update.error ?? create.error ?? remove.error;

  function save() {
    if (!canSave || section === null || priceCents === null) return;
    const fields = { name: name.trim(), section, priceCents, description: description.trim() };
    const done = { onSuccess: () => router.back() };
    if (item) update.mutate(fields, done);
    else create.mutate(fields, done);
  }

  function confirmDelete() {
    if (!item) return;
    Alert.alert(`Delete ${item.name}?`, 'It leaves your menu for good. Past orders keep it.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => remove.mutate(item.id, { onSuccess: () => router.back() }),
      },
    ]);
  }

  return (
    <FormPage
      title={item ? 'Edit item' : 'New item'}
      backLabel="Back to the menu"
      busy={saving || remove.isPending}
      footer={
        <>
          <Button onPress={save} disabled={!canSave} loading={saving}>
            {item ? 'Save' : 'Add to the menu'}
          </Button>
          {item && (
            <Button variant="text" onPress={confirmDelete} loading={remove.isPending}>
              {'Delete item'}
            </Button>
          )}
        </>
      }
    >
      {item && <ItemPhoto item={item} />}
      <LabeledField label="Name" value={name} onChangeText={setName} autoCapitalize="sentences" />
      <View style={{ gap: 8 }}>
        <ThemedText type="subhead" weight="semibold">
          {'Section'}
        </ThemedText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SECTIONS.map((option) => (
            <Chip
              key={option.section}
              label={option.label}
              selected={section === option.section}
              onPress={() => setSection(option.section)}
            />
          ))}
        </View>
      </View>
      <LabeledField
        label="Price in euros"
        hint={price !== '' && priceCents === null ? 'Type a price like 3,50.' : undefined}
        value={price}
        onChangeText={setPrice}
        placeholder="3,50"
        keyboardType="decimal-pad"
      />
      <LabeledField
        label="Description"
        value={description}
        onChangeText={setDescription}
        multiline
        maxLength={200}
        style={{ minHeight: 88, paddingTop: 14, textAlignVertical: 'top' }}
      />
      {failed && (
        <ThemedText color="error" accessibilityRole="alert">
          {errorText(failed)}
        </ThemedText>
      )}
    </FormPage>
  );
}

/** The item's photo, if it has one, and the button to add or change it. */
function ItemPhoto({ item }: { item: MenuItem }) {
  const theme = useTheme();
  const upload = useMenuItemPhoto(item.id);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
      <View
        style={{
          width: 88,
          height: 88,
          borderRadius: Radius.card,
          overflow: 'hidden',
          backgroundColor: theme.surfaceMuted,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {upload.isPending ? (
          <ActivityIndicator />
        ) : item.image ? (
          <Image
            source={{ uri: item.image }}
            contentFit="cover"
            style={{ width: '100%', height: '100%' }}
            accessibilityLabel={`Photo of ${item.name}`}
          />
        ) : (
          <Icon name="camera" color="ink2" />
        )}
      </View>
      <View style={{ flex: 1, gap: 4, alignItems: 'flex-start' }}>
        <Button
          variant="secondary"
          size="small"
          onPress={() => upload.mutate()}
          disabled={upload.isPending}
        >
          {item.image ? 'Change photo' : 'Add a photo'}
        </Button>
        {upload.isError && (
          <ThemedText type="caption" color="error">
            {'It didn’t upload. Try again.'}
          </ThemedText>
        )}
      </View>
    </View>
  );
}
