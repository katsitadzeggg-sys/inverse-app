import { requireSession } from '@/lib/session';
import BarcodeImport from './barcode-import';

export const metadata = { title: 'მეორე ბარკოდები' };

export default async function BarcodesPage() {
  const { company } = await requireSession();
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">მეორე ბარკოდები სიიდან</h1>
      <p className="text-sm text-ink-faint">
        ატვირთეთ პროგრამის ბარკოდების სია (შტრიხკოდი + დასახელება). ერთი დასახელების ყველა
        ბარკოდი ერთ პროდუქტზე დაჯდება კომპანიაში „{company.name}“: თუ ერთ-ერთი უკვე არის ბაზაში,
        დანარჩენები მას მეორე ბარკოდად მიებმება. სხვა პროდუქტზე არსებულ კოდს არაფერი შეეხება.
      </p>
      <BarcodeImport />
    </div>
  );
}
