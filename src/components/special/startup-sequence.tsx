import { useEffect, useState } from "react";
import BootLogo from "@/components/special/boot-logo";
import StartupSplash from "@/components/special/startup-splash";
import styles from "@/styles/startup-sequence.module.css";

// Cold-start sequence: the logo boot animation plays first, then cross-fades
// into the mascot loading splash (which stays until the backend config arrives
// and the real layout takes over). Dev preview (?splash=1) reuses this too.
type Phase = "boot" | "fade" | "mascot";

const StartupSequence = () => {
  const [phase, setPhase] = useState<Phase>("boot");

  useEffect(() => {
    if (phase !== "fade") return;
    const id = window.setTimeout(() => setPhase("mascot"), 550);
    return () => window.clearTimeout(id);
  }, [phase]);

  return (
    <div className={styles.wrap} data-phase={phase}>
      <div className={styles.bootLayer} aria-hidden={phase !== "boot"}>
        <BootLogo onComplete={() => setPhase("fade")} />
      </div>
      <div className={styles.mascotLayer} aria-hidden={phase === "boot"}>
        <StartupSplash />
      </div>
    </div>
  );
};

export default StartupSequence;
