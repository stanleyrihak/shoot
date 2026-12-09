import { ApiError, type Cafe, type CafeCategory, parsePriceInput } from '@shoot/shared';
import { Button, ThemedText } from '@shoot/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Chip } from '@/components/chip';
import { FormPage } from '@/components/form-page';
import { LabeledField } from '@/components/labeled-field';
import { useUpdateCafe } from '@/data/use-update-cafe';
import { useSession } from '@/providers/session-provider';

const CATEGORIES: { category: CafeCategory; label: string }[] = [
  { category: 'coffee', label: 'Coffee' },
  { category: 'pastry', label: 'Pastries' },
  { category: 'lunch', label: 'Lunch' },
];

/** The furthest the server lets a café deliver, and the highest delivery fee: €5. */
const MAX_RADIUS_M = 500;
const MAX_DELIVERY_FEE_CENTS = 500;

/** "12" → 12, when it's a whole number from min to max; otherwise null. */
function wholeNumber(text: string, min: number, max: number) {
  if (!/^\d{1,4}$/.test(text.trim())) return null;
  const value = Number(text.trim());
  return value >= min && value <= max ? value : null;
}

/** The café as customers see it: name, phone, how fast, how far, delivery fee, categories. */
export default function CafeDetailsScreen() {
  const cafe = useSession().seller?.cafe;
  if (!cafe) return null;
  // Keyed by the café, so the fields start from its saved values.
  return <DetailsForm key={cafe.id} cafe={cafe} />;
}

function DetailsForm({ cafe }: { cafe: Cafe }) {
  const update = useUpdateCafe();
  const [name, setName] = useState(cafe.name);
  const [phone, setPhone] = useState(cafe.phone);
  const [readyIn, setReadyIn] = useState(String(cafe.readyInMin));
  const [radius, setRadius] = useState(String(cafe.radiusM));
  const [fee, setFee] = useState((cafe.deliveryFeeCents / 100).toFixed(2));
  const [categories, setCategories] = useState<CafeCategory[]>(cafe.categories);

  const readyInMin = wholeNumber(readyIn, 1, 60);
  const radiusM = wholeNumber(radius, 20, MAX_RADIUS_M);
  const feeCents = parsePriceInput(fee);
  const feeOk = feeCents !== null && feeCents <= MAX_DELIVERY_FEE_CENTS;
  const canSave =
    name.trim().length > 0 &&
    phone.trim().length > 0 &&
    readyInMin !== null &&
    radiusM !== null &&
    feeOk &&
    categories.length > 0;

  function toggle(category: CafeCategory) {
    setCategories((current) =>
      current.includes(category)
        ? current.filter((candidate) => candidate !== category)
        : [...current, category],
    );
  }

  function save() {
    if (!canSave || readyInMin === null || radiusM === null || feeCents === null) return;
    update.mutate(
      {
        name: name.trim(),
        phone: phone.trim(),
        readyInMin,
        radiusM,
        deliveryFeeCents: feeCents,
        categories,
      },
      { onSuccess: () => router.back() },
    );
  }

  return (
    <FormPage
      title="Café details"
      lede="What customers see when they choose a café."
      backLabel="Back to the stand"
      busy={update.isPending}
      footer={
        <Button onPress={save} disabled={!canSave} loading={update.isPending}>
          {'Save'}
        </Button>
      }
    >
      <LabeledField label="Café name" value={name} onChangeText={setName} />
      <LabeledField
        label="Phone"
        hint="With the country code, like +358 40 123 4567. Customers call it from their order."
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
      />
      <LabeledField
        label="Ready in (minutes)"
        hint="From accepting an order to setting off with it. 1 to 60."
        value={readyIn}
        onChangeText={setReadyIn}
        keyboardType="number-pad"
      />
      <LabeledField
        label="Delivers within (metres)"
        hint={`Measured from your stand. 20 to ${MAX_RADIUS_M}.`}
        value={radius}
        onChangeText={setRadius}
        keyboardType="number-pad"
      />
      <LabeledField
        label="Delivery fee in euros"
        hint="Yours, for bringing the order. Up to €5. Placed orders keep the fee they had."
        value={fee}
        onChangeText={setFee}
        keyboardType="decimal-pad"
      />
      <View style={{ gap: 8 }}>
        <ThemedText type="subhead" weight="semibold">
          {'Shown under'}
        </ThemedText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {CATEGORIES.map(({ category, label }) => (
            <Chip
              key={category}
              label={label}
              selected={categories.includes(category)}
              onPress={() => toggle(category)}
            />
          ))}
        </View>
      </View>

      {update.isError && (
        <ThemedText color="error" accessibilityRole="alert">
          {update.error instanceof ApiError && update.error.status === 400
            ? update.error.message
            : 'It didn’t save. Check the connection and try again.'}
        </ThemedText>
      )}
    </FormPage>
  );
}
