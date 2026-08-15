import { redirect } from 'next/navigation';

/** The console has no marketing surface; the root goes straight to the console. */
export default function Home() {
  redirect('/dashboard');
}
