import {
  ApiError,
  type Cafe,
  type CafeCategory,
  type Coordinates,
  createApiClient,
  devServerHost,
  type DeclineReason,
  type MenuItem,
  type MenuSection,
  type OpeningHours,
  type Order,
  type Track,
} from '@shoot/shared';
import { fetch as expoFetch } from 'expo/fetch';
import Constants from 'expo-constants';
import { File } from 'expo-file-system';
import { NativeModules } from 'react-native';

import { endSession, getToken } from '@/data/session';

/**
 * Where the server is: EXPO_PUBLIC_API_URL if set, else the computer running `npx expo start`
 * (Expo knows its Wi-Fi address) on the server's port, 4000. Same rule as the customer app.
 */
function findApiUrl() {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  // The code came from Metro on this computer; the server runs next to it, on port 4000.
  // Old and new React Native architecture expose it differently; one of the two is there.
  const sourceCode = NativeModules.SourceCode as
    { scriptURL?: string; getConstants?: () => { scriptURL?: string } } | undefined;
  const scriptUrl = sourceCode?.scriptURL ?? sourceCode?.getConstants?.().scriptURL;
  const host = devServerHost(Constants.expoConfig?.hostUri, scriptUrl) ?? 'localhost';
  return `http://${host}:4000`;
}

export const API_URL = findApiUrl();

const { request, authHeaders } = createApiClient({
  baseUrl: API_URL,
  getToken,
  onUnauthorized: endSession,
});

/** What a café that signed up still needs before it can go live (the Stand tab's checklist). */
export type GoLiveStep =
  'phone' | 'location' | 'image' | 'cover' | 'openingHours' | 'menu' | 'payments';

export type Seller = {
  id: string;
  name: string;
  email: string;
  cafe: Cafe;
  /** Empty once the café is live. */
  missingToGoLive: GoLiveStep[];
};

// Every call to the server, in one file. Screens and hooks never see URLs or HTTP.
// The endpoints are described in server/README.md ("Orders: the seller", "Cafés: …").

export function signIn(email: string, password: string) {
  return request<{ token: string; seller: Seller }>('/seller/auth/sign-in', {
    method: 'POST',
    json: { email, password },
  });
}

export type SignUpInput = {
  code: string;
  cafeName: string;
  name: string;
  email: string;
  password: string;
};

/** A new café, with the invite code from Shoot. Signs its owner in, like signIn. */
export function signUp(input: SignUpInput) {
  return request<{ token: string; seller: Seller }>('/seller/auth/sign-up', {
    method: 'POST',
    json: input,
  });
}

export function signOut() {
  return request<void>('/seller/auth/sign-out', { method: 'POST' });
}

export function getMe() {
  return request<Seller>('/seller/me');
}

/** The café's live orders, oldest first, then the last 20 finished ones. */
export function getQueue() {
  return request<Order[]>('/seller/orders');
}

export function acceptOrder(id: string) {
  return request<Order>(`/seller/orders/${id}/accept`, { method: 'POST' });
}

export function declineOrder(id: string, reason: DeclineReason) {
  return request<Order>(`/seller/orders/${id}/decline`, { method: 'POST', json: { reason } });
}

export function startDelivery(id: string) {
  return request<Order>(`/seller/orders/${id}/on-my-way`, { method: 'POST' });
}

export function markDelivered(id: string) {
  return request<Order>(`/seller/orders/${id}/delivered`, { method: 'POST' });
}

/** The WebSocket address for live order updates, or null when signed out. */
export function liveUrl(token: string | null) {
  return token ? `${API_URL.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(token)}` : null;
}

/** The seller's position during the walk. Sent by the background task (location/). */
export function sendPosition(id: string, coordinates: Coordinates) {
  return request<void>(`/seller/orders/${id}/position`, { method: 'POST', json: coordinates });
}

/** The latest positions of an order on its way (the customer's live dot). */
export function getTrack(id: string) {
  return request<Track>(`/seller/orders/${id}/track`);
}

/** The Menu tab: every item, sold-out ones too. */
export function getMenu() {
  return request<MenuItem[]>('/seller/menu');
}

export type MenuItemChanges = {
  soldOut?: boolean;
  name?: string;
  priceCents?: number;
  description?: string;
  section?: MenuSection;
};

/** Sold out or back, a new name, price, description or section. Answers with the item saved. */
export function updateMenuItem(id: string, changes: MenuItemChanges) {
  return request<MenuItem>(`/seller/menu-items/${id}`, { method: 'PATCH', json: changes });
}

export type NewMenuItem = {
  name: string;
  priceCents: number;
  section: MenuSection;
  description: string;
};

/** A new item at the end of the menu. Its photo comes after, with uploadMenuItemPhoto. */
export function createMenuItem(item: NewMenuItem) {
  return request<MenuItem>('/seller/menu-items', { method: 'POST', json: item });
}

/** Off the menu for good. Past orders keep their copy. */
export function deleteMenuItem(id: string) {
  return request<void>(`/seller/menu-items/${id}`, { method: 'DELETE' });
}

export type CafeChanges = {
  name?: string;
  phone?: string;
  readyInMin?: number;
  radiusM?: number;
  deliveryFeeCents?: number;
  categories?: CafeCategory[];
  openingHours?: OpeningHours;
  isPaused?: boolean;
  coordinates?: Coordinates;
};

/**
 * The café's details, "Pause orders" and "Sell from here": only the fields sent change.
 * Answers with the café as saved.
 */
export function updateCafe(changes: CafeChanges) {
  return request<Cafe>('/seller/cafe', { method: 'PATCH', json: changes });
}

/** "Go live": customers see the café. Refused with `missing` while something's missing. */
export function publishCafe() {
  return request<Cafe>('/seller/cafe/publish', { method: 'POST' });
}

/** A photo picked on the phone: its file and, when the picker knows it, its type. */
export type PickedPhoto = { uri: string; mimeType?: string | null };

/**
 * Sends a photo as the request body, the way the server takes photos: the bytes as they are,
 * with their type. expo/fetch sends binary bodies reliably.
 */
async function sendPhoto<T>(path: string, photo: PickedPhoto): Promise<T> {
  const bytes = await new File(photo.uri).bytes();
  const type = photo.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  let response;
  try {
    response = await expoFetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': type, ...authHeaders() },
      body: bytes,
    });
  } catch {
    throw new ApiError(0, 'network', 'We can’t reach the server. Check your connection.');
  }
  const body = (await response.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
  };
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body.error ?? 'upload_failed',
      body.message ?? 'The photo didn’t upload.',
    );
  }
  return body as T;
}

/** `image`: on the café list and orders. `cover`: the wide photo at the top of the menu. */
export function uploadCafePhoto(kind: 'image' | 'cover', photo: PickedPhoto) {
  return sendPhoto<Cafe>(`/seller/cafe/photos/${kind}`, photo);
}

export function uploadMenuItemPhoto(id: string, photo: PickedPhoto) {
  return sendPhoto<MenuItem>(`/seller/menu-items/${id}/photo`, photo);
}

/** not_started: no Stripe account yet. pending: Stripe still needs details. ready. */
export type PaymentsStatus = 'not_started' | 'pending' | 'ready';

/** Asks the server, which asks Stripe. */
export function getPayments() {
  return request<{ status: PaymentsStatus }>('/seller/payments');
}

/**
 * "Set up payments": a fresh link to Stripe's form (null with fake payments: nothing to fill
 * in). `returnTo`: this app's own address, where the browser comes back to when done.
 */
export function startPaymentsSetup(returnTo: string) {
  return request<{ url: string | null; status: PaymentsStatus }>('/seller/payments/onboarding', {
    method: 'POST',
    json: { returnTo },
  });
}
