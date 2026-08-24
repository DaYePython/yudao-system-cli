import { ApiClient } from './http.js'

/** 权限分配（v1.2 设计稿 §1.3：角色菜单/用户角色，assign 均为全量替换语义） */
export interface PermissionApi {
  /** 角色当前菜单 id 全集 */
  listRoleMenus(roleId: number): Promise<number[]>
  /** 全量替换角色菜单；跨 visit 租户时超套餐范围被后端静默剔除（提交后须回读对比） */
  assignRoleMenu(roleId: number, menuIds: number[]): Promise<void>
  /** 用户当前角色 */
  listUserRoles(userId: number): Promise<number[]>
  /** 全量替换用户角色 */
  assignUserRole(userId: number, roleIds: number[]): Promise<void>
}

export function createPermissionApi(client: ApiClient): PermissionApi {
  return {
    async listRoleMenus(roleId) {
      return client.request<number[]>('/system/permission/list-role-menus', { params: { roleId } })
    },
    async assignRoleMenu(roleId, menuIds) {
      return client.request<void>('/system/permission/assign-role-menu', { method: 'POST', body: { roleId, menuIds } })
    },
    async listUserRoles(userId) {
      return client.request<number[]>('/system/permission/list-user-roles', { params: { userId } })
    },
    async assignUserRole(userId, roleIds) {
      return client.request<void>('/system/permission/assign-user-role', { method: 'POST', body: { userId, roleIds } })
    }
  }
}
