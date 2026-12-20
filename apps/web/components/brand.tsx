import Link from "next/link";
export function Brand({dark=false,compact=false}:{dark?:boolean;compact?:boolean}) {
  return <Link href="/" className={"brand "+(dark?"brand-dark":"")} aria-label="Study Case Manager home"><span className="brand-icon"><img src="/scm/icons/k2-icon-192.png" alt="" /></span>{!compact&&<span>Study Case<span className="brand-manager"> Manager</span></span>}</Link>;
}
