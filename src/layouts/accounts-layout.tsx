import { Box, Flex } from "@chakra-ui/react";
import { useRouter } from "next/router";
import React from "react";
import AccountsPageNav from "@/components/accounts-page-nav";

/**
 * 「账户 → 实例管理」的外壳：页面顶部保留账户页的三个页签，
 * 下面才是实例管理（左侧实例栏 + 详情页签 + 内容）。
 * 布局挂载见 `src/pages/_app.tsx` 里 `/accounts/instances` 前缀的映射。
 */
const AccountsLayout: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const router = useRouter();

  return (
    <Flex direction="column" h="100%" minH={0}>
      <AccountsPageNav
        current="instances"
        onSelect={(view) => {
          if (view === "instances") return;
          router.push({ pathname: "/accounts", query: { view } });
        }}
      />
      <Box
        flex="1"
        minH={0}
        display="flex"
        flexDirection="column"
        className="content-full-y"
      >
        {children}
      </Box>
    </Flex>
  );
};

export default AccountsLayout;
