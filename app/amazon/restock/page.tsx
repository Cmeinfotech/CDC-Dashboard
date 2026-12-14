import { redirect } from 'next/navigation';

export default function RestockPage() {
  redirect('/amazon/inventory?view=restock');
}
