import StormConnectionNotice from "@/components/StormConnectionNotice";

export default function StormLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <StormConnectionNotice />
      {children}
    </>
  );
}
