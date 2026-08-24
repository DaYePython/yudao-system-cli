# recipes.md — 管道配方

## 备份
```bash
# 字典类型全量备份（stdout 纯数据，可重定向）
yudao dict type list --all --json > dict-types-backup.json

# 菜单全量备份
yudao menu list --json > menus-backup.json

# 某类型字典数据
yudao dict data list --type system_user_sex --json > dict-data-backup.json
```

## jq 提取
```bash
# 树里找菜单 id
yudao menu tree --json | jq -r '.. | .menu? // empty | select(.name == "系统管理") | .id'

# 某父级下全部按钮 → id + name
yudao menu list --parent 系统管理 --json | jq -r '.data[] | select(.type == 3) | "\(.id)\t\(.name)"'

# 脚本取参数值
VALUE=$(yudao config get some.key)   # 人类模式即裸值
```

## 批量创建（NDJSON）
```bash
# 先建目录拿到 id（如 6700），再批量挂子菜单
cat > menus.ndjson <<'EOF'
{"name":"报表A","type":2,"path":"a","component":"report/a/index","parentId":6700}
{"name":"报表B","type":2,"path":"b","component":"report/b/index","parentId":6700}
EOF
cat menus.ndjson | yudao menu create --from-file - --json
# 逐行一个 envelope；整体退出码 7 = 部分失败，逐行找 ok:false
```

## CI：先确认会话再干活
```bash
yudao auth status --json | jq -e '.data.loggedIn == true' \
  || echo "$YUDAO_PASSWORD" | yudao auth login -u admin --password-stdin --json
```

## 一条龙：目录 → 菜单 → 按钮
```bash
DIR_ID=$(yudao menu create --type dir --name 报表中心 --path /report --icon ep:pie-chart --json | jq -r '.data.id')
MENU_ID=$(yudao menu create --type menu --name 销售报表 --parent "$DIR_ID" --path sales \
  --component report/sales/index --component-name ReportSales --permission report:sales:list --json | jq -r '.data.id')
yudao menu create --type button --name 销售导出 --parent "$MENU_ID" --permission report:sales:export --json
```

## 一条龙（v1.2）：新菜单发布到套餐 → 级联所有绑定租户
```bash
# 1. 建三级菜单（同上配方，拿 DIR_ID）

# 2. 并入套餐前先预演：看清 diff 与会波及哪些租户
yudao tenant package update 基础套餐 --add-menu "$DIR_ID" --dry-run --json | jq '.data | {diff, affectedTenants}'

# 3. 确认无误后正式执行（后端自动同步到所有绑定租户）
yudao tenant package update 基础套餐 --add-menu "$DIR_ID" --json | jq '.data | {diff, affectedTenants}'

# 4. 验证：回读套餐菜单数
yudao tenant package get 基础套餐 --json | jq '.data.menuIds | length'
```

## 租户环境一键拉起（CI/初始化）
```bash
# 套餐 upsert（按名查，无则建；menuIds 取菜单前几个真实 id）
PKG_ID=$(yudao tenant package get e2e-套餐 --json 2>/dev/null | jq -r '.data.id // empty')
[ -z "$PKG_ID" ] && PKG_ID=$(yudao tenant package create --name e2e-套餐 \
  --menu-ids "$(yudao menu list --json | jq -r '[.data[:3][].id] | join(",")')" --json | jq -r '.data.id')

# 租户（后端级联建管理员 + tenant_admin 角色）
echo "$TENANT_ADMIN_PWD" | yudao tenant create --name e2e-租户 --package "$PKG_ID" \
  --expire-time +1y --account-count 10 --username e2eadmin --password-stdin --json
```

## 给租户建用户并分配角色（跨租户 visit）
```bash
TID=2
# 建用户（请求落到租户 2，登录会话不变）
echo "$USER_PWD" | yudao user create --username tester1 --nickname 测试员 \
  --password-stdin --visit-tenant-id "$TID" --json
UID=$(yudao user get tester1 --visit-tenant-id "$TID" --json | jq -r '.data.id')
# 分配角色（--roles 接受 id 或 name）
yudao permission assign-user-role "$UID" --roles tenant_admin --visit-tenant-id "$TID" --json
# 回读验证
yudao permission list-user-roles "$UID" --visit-tenant-id "$TID" --json
```

注意：若 `.env` 文件里常驻了 `VITE_VISIT_TENANT_ID`，**所有**命令默认落到该租户视角（菜单列表也会被套餐过滤）——批量脚本里建议显式 `--visit-tenant-id <tid>` 或 `--visit-tenant-id 0` 声明意图；当前生效值用 `yudao auth status --json | jq '.data.visitTenantId'` 查看。
