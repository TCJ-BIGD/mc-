import { useRouter } from "next/router";
import { useEffect } from "react";
import { useGlobalData } from "@/contexts/global-data";
import { useRoutingHistory } from "@/contexts/routing-history";

// 进入「账户 → 实例管理」：优先回到上次看的实例页，其次当前选中的实例，
// 都没有就落到全部实例列表。
const AccountsInstancesIndexPage = () => {
  const router = useRouter();
  const { history } = useRoutingHistory();
  const { selectedInstance } = useGlobalData();

  useEffect(() => {
    const last = [...history]
      .reverse()
      .find((route) => route.startsWith("/accounts/instances/details/"));

    if (last) {
      router.replace(last);
      return;
    }

    if (selectedInstance) {
      router.replace({
        pathname: "/accounts/instances/details/[id]/overview",
        query: { id: selectedInstance.id },
      });
      return;
    }

    router.replace("/accounts/instances/list");
  }, [history, router, selectedInstance]);

  return null;
};

export default AccountsInstancesIndexPage;
