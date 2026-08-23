import { ApiClient } from './http.js'

/** 菜单类型（CLI 用词 ↔ 后端数字） */
export type MenuType = 'dir' | 'menu' | 'button'
export const MENU_TYPE_CODES: Record<MenuType, number> = { dir: 1, menu: 2, button: 3 }
export const MENU_TYPE_NAMES: Record<number, MenuType> = { 1: 'dir', 2: 'menu', 3: 'button' }

export interface MenuVO {
  id?: number
  name: string
  permission?: string
  type: number
  sort?: number
  parentId: number
  path?: string
  icon?: string
  component?: string
  componentName?: string
  status?: number
  visible?: boolean
  keepAlive?: boolean
  alwaysShow?: boolean
  createTime?: number
}

export interface MenuApi {
  list(params?: { name?: string; status?: number }): Promise<MenuVO[]>
  simpleList(): Promise<MenuVO[]>
  get(id: number): Promise<MenuVO>
  create(data: MenuVO): Promise<number>
  update(data: MenuVO): Promise<void>
  remove(id: number): Promise<void>
}

export function createMenuApi(client: ApiClient): MenuApi {
  return {
    async list(params = {}) {
      return client.request<MenuVO[]>('/system/menu/list', { params: { name: params.name, status: params.status } })
    },
    async simpleList() {
      return client.request<MenuVO[]>('/system/menu/simple-list')
    },
    async get(id) {
      return client.request<MenuVO>('/system/menu/get', { params: { id } })
    },
    async create(data) {
      return client.request<number>('/system/menu/create', { method: 'POST', body: data })
    },
    async update(data) {
      return client.request<void>('/system/menu/update', { method: 'PUT', body: data })
    },
    async remove(id) {
      return client.request<void>('/system/menu/delete', { params: { id }, method: 'DELETE' })
    }
  }
}
