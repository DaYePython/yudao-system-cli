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
