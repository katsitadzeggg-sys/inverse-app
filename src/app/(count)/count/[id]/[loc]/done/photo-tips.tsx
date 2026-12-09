/**
 * How to photograph a shelf so the photo check can count it (Giorgi, 10.12:
 * a second check with more photos came out worse). Shown to managers first,
 * open while the shelf has no photo yet, folded afterwards.
 */
export default function PhotoTips({ open }: { open: boolean }) {
  return (
    <details
      open={open}
      className="rounded-control border-2 border-[#90cdf4] bg-[#ebf8ff] px-4 py-3 text-sm text-[#2c5282]"
    >
      <summary className="cursor-pointer text-base font-semibold">
        📸 როგორ გადავიღოთ თარო, რომ ფოტოთი შემოწმებამ სწორად დაითვალოს
      </summary>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5">
        <li>
          <b>ჯერ მთელი თარო ერთ ფოტოზე</b> — პირდაპირ წინიდან, 1–1,5 მეტრიდან, თარო მთლიანად კადრში.
        </li>
        <li>
          <b>გრძელი თარო</b> — 2–3 ფოტო მარცხნიდან მარჯვნივ, ერთმანეთს ცოტათი რომ ფარავდეს. ერთი და
          იგივე ადგილი ბევრჯერ ნუ გადაიღე.
        </li>
        <li>
          <b>ტელეფონი სწორად</b> — თაროს პარალელურად, ქვევით ან ზევით დახრის გარეშე; 1 წამით გაჩერდი
          და ეკრანზე შეეხე ფოკუსისთვის.
        </li>
        <li>
          <b>სინათლე</b> — ბლიკი არ იყოს: პრიალა შეფუთვაზე ფლეში გამორთე და ცოტა გვერდიდან გადაიღე.
        </li>
        <li>
          <b>ახლო ფოტო</b> — მხოლოდ იმ პროდუქტის, რომელიც ცუდად ჩანს, და ისე, რომ სახელი
          იკითხებოდეს.
        </li>
        <li>
          <b>უკანა რიგები</b> — თუ წინა რიგს მიღმა მეტია, ზემოდან ერთი ფოტო დაამატე.
        </li>
        <li>
          <b>ვიდეო</b> — საჭირო არ არის, თუ 3 ფოტო უკვე გაქვს; თუ იღებ, ნელა, 5–10 წამი, თაროს
          გასწვრივ.
        </li>
      </ol>
    </details>
  );
}
