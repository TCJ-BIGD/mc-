import { Flex } from "@chakra-ui/react";
import React from "react";
import { useTranslation } from "react-i18next";
import NavMenu from "@/components/common/nav-menu";

export type AccountsViewKey = "players" | "worlds" | "instances";

interface AccountsPageNavProps {
  current: AccountsViewKey;
  onSelect: (view: AccountsViewKey) => void;
}

/**
 * 账户页的一级导航（角色 / 世界 / 实例管理）。
 * 账户页与「账户 → 实例管理」内嵌的实例页面共用同一个组件，
 * 这样在两棵树之间来回切换时导航条的样式与位置完全一致。
 */
const AccountsPageNav: React.FC<AccountsPageNavProps> = ({
  current,
  onSelect,
}) => {
  const { t } = useTranslation();

  return (
    <Flex justify="center" mb={4} flexShrink={0}>
      <NavMenu
        orientation="horizontal"
        className="sdcl-page-nav"
        size="sm"
        items={[
          {
            label: t("AccountsPage.view.players"),
            value: "players",
            dataFrogTarget: "accounts-players",
          },
          {
            label: t("AccountsPage.view.worlds"),
            value: "worlds",
            dataFrogTarget: "accounts-worlds",
          },
          {
            label: t("AccountsPage.view.instances"),
            value: "instances",
            dataFrogTarget: "accounts-instances",
          },
        ]}
        selectedKeys={[current]}
        onClick={(value) => onSelect(value as AccountsViewKey)}
      />
    </Flex>
  );
};

export default AccountsPageNav;
