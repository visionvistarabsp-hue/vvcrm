export default function BrandFooter({ className = '' }: { className?: string }) {
  return (
    <footer className={`text-center text-[11px] text-ink-faint ${className}`}>
      © {new Date().getFullYear()} SalesPoint CRM · Created by Vision Techshilpi Pvt Ltd
    </footer>
  );
}
