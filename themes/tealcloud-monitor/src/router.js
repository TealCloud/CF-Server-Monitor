import { createRouter, createWebHashHistory } from 'vue-router'
import Dashboard from './views/Dashboard.vue'
import ServerDetail from './views/ServerDetail.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'dashboard', component: Dashboard },
    { path: '/server/:id', name: 'server', component: ServerDetail },
    { path: '/:pathMatch(.*)*', name: 'not-found', component: { render: () => null } },
  ],
  scrollBehavior(to, from, savedPosition) {
    return savedPosition ?? (to.fullPath === from.fullPath ? false : { top: 0 })
  },
})
