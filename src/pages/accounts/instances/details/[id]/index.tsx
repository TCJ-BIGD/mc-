import { useRouter } from "next/router";
import { useEffect } from "react";
import { useRoutingHistory } from "@/contexts/routing-history";

// 实例详情默认页：回到这个实例上次看的页签，否则概览
const AccountsInstanceDetailIndexPage = () => {
  const router = useRouter();
  const { id } = router.query;
  const { history } = useRoutingHistory();

  useEffect(() => {
    if (id === undefined) {
      router.replace("/accounts/instances/list");
      return;
    }

    const instanceId = Array.isArray(id) ? id[0] : id;
    const prefix = `/accounts/instances/details/${encodeURIComponent(instanceId)}/`;
    const last = [...history]
      .reverse()
      .find((route) => route.startsWith(prefix));

    router.replace(
      last || {
        pathname: "/accounts/instances/details/[id]/overview",
        query: { id: instanceId },
      }
    );
  }, [history, router, id]);

  return null;
};

export default AccountsInstanceDetailIndexPage;
