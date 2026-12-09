import { Redirect } from 'expo-router';

/**
 * Where Stripe's form comes back to: "shootseller://payments" (or Expo Go's "exp://…/--/payments").
 * The browser usually catches that address itself, but Android can also hand it to the app as
 * a link. Then this screen opens, and goes straight to the Stand tab, where Payments is.
 */
export default function PaymentsReturn() {
  return <Redirect href="/stand" />;
}
