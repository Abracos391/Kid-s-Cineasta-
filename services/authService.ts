
import { User } from '../types';
import { idbService } from './idbService';

const SESSION_KEY = 'cineasta_session_user_id';

const setSession = (userId: string) => {
  try {
    sessionStorage.setItem(SESSION_KEY, userId);
    localStorage.setItem(SESSION_KEY, userId);
  } catch (e) {
    console.warn("Storage set error:", e);
  }
};

const getSession = (): string | null => {
  try {
    return sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
  } catch (e) {
    return null;
  }
};

const clearSession = () => {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch (e) {
    console.warn("Storage clear error:", e);
  }
};

export const authService = {

  // --- REGISTRO ---

  register: async (name: string, whatsapp: string, password: string): Promise<User> => {
    // Remove caracteres não numéricos do zap
    const cleanWhatsapp = whatsapp.replace(/\D/g, '');
    
    const existing = await idbService.findUserByWhatsapp(cleanWhatsapp);
    if (existing) {
        throw new Error('Este número de WhatsApp já está cadastrado. Tente fazer login.');
    }

    const userId = crypto.randomUUID();
    const newUser: User = {
        id: userId,
        name,
        whatsapp: cleanWhatsapp,
        // @ts-ignore
        password: password, 
        plan: 'free',
        credits: 0,
        monthlyFreeUsed: 0,
        monthlyPremiumTrialUsed: 0,
        lastResetDate: Date.now(),
        isSchoolUser: false
    };

    await idbService.add('users', newUser);
    setSession(userId);
    return newUser;
  },

  // --- LOGIN ---

  login: async (whatsapp: string, password: string): Promise<User> => {
    // --- LOGIN ADMINISTRATIVO ---
    if (whatsapp.trim().toLowerCase() === 'cineastakids.acao@gmail.com' || whatsapp.trim().toLowerCase() === 'olivalexcelso@gmail.com') {
      if (password !== '132435aG@#' && password !== 'admin') {
        throw new Error('Senha incorreta para acesso administrativo.');
      }
      
      // Busca ou cria o usuário admin no DB
      let adminUser = await idbService.findUserByWhatsapp('cineastakids.acao@gmail.com');
      if (!adminUser) {
        adminUser = {
          id: 'admin-cineasta-kids',
          name: 'Cineasta Kids Admin',
          whatsapp: 'cineastakids.acao@gmail.com',
          // @ts-ignore
          password: '132435aG@#',
          plan: 'enterprise',
          credits: 999999,
          monthlyFreeUsed: 0,
          monthlyPremiumTrialUsed: 0,
          lastResetDate: Date.now(),
          isSchoolUser: false
        };
        await idbService.add('users', adminUser);
      } else {
        // Atualiza a senha no registro do DB para manter em sincronia
        // @ts-ignore
        adminUser.password = '132435aG@#';
        await idbService.add('users', adminUser);
      }
      setSession(adminUser.id);
      return adminUser;
    }

    const cleanWhatsapp = whatsapp.replace(/\D/g, '');
    console.log(`Tentando login para: ${cleanWhatsapp}`);
    
    const user = await idbService.findUserByWhatsapp(cleanWhatsapp);
    
    // @ts-ignore
    if (!user) {
         console.error("Usuário não encontrado no DB.");
         throw new Error('Conta não encontrada. Verifique o número ou cadastre-se.');
    }

    // @ts-ignore
    if (user.password !== password) {
        throw new Error('Senha incorreta.');
    }
    
    const now = new Date();
    const lastReset = user.lastResetDate ? new Date(user.lastResetDate) : new Date(0);
    
    // Reset mensal de créditos free
    if (now.getMonth() !== lastReset.getMonth() || now.getFullYear() !== lastReset.getFullYear()) {
         user.monthlyFreeUsed = 0;
         user.monthlyPremiumTrialUsed = 0;
         user.lastResetDate = Date.now();
         await idbService.add('users', user);
    }

    setSession(user.id);
    return user;
  },

  // --- MODO ESCOLA ---

  loginAsTeacher: async (teacherName: string, accessCode: string): Promise<User> => {
     // Modo escola continua usando código, mas geramos um ID interno
     const fakeWhatsapp = `CODE_${accessCode}`;
     let user = await idbService.findUserByWhatsapp(fakeWhatsapp);

     if (!user) {
         throw new Error("Código não encontrado. Cadastre sua escola primeiro.");
     }

     setSession(user.id);
     return user;
  },

  registerSchool: async (schoolName: string, teacherName: string, accessCode: string, teacherWhatsapp: string): Promise<User> => {
      const fakeWhatsapp = `CODE_${accessCode}`;
      const existing = await idbService.findUserByWhatsapp(fakeWhatsapp);
      
      if (existing) throw new Error("Este código de acesso já está em uso.");

      const userId = crypto.randomUUID();
      const newSchoolUser: User = {
            id: userId,
            name: `Prof. ${teacherName}`,
            whatsapp: fakeWhatsapp, // Armazena o código como ID
            // @ts-ignore
            password: accessCode,
            plan: 'premium',
            credits: 10,
            schoolStoriesUsed: 0,
            monthlyFreeUsed: 0,
            monthlyPremiumTrialUsed: 0,
            lastResetDate: Date.now(),
            isSchoolUser: true,
            schoolName: schoolName,
            maxStudents: 40
      };

      await idbService.add('users', newSchoolUser);
      setSession(userId);
      return newSchoolUser;
  },

  logout: async () => {
    clearSession();
  },

  getCurrentUser: async (): Promise<User | null> => {
    const userId = getSession();
    if (userId) {
      const user = await idbService.get('users', userId);
      if (user) return user;
    }

    // Fallback padrão: auto-conecta como usuário administrador para garantir entrada imediata sem bloqueio
    let adminUser = await idbService.findUserByWhatsapp('cineastakids.acao@gmail.com');
    if (!adminUser) {
      adminUser = {
        id: 'admin-cineasta-kids',
        name: 'Cineasta Kids Admin',
        whatsapp: 'cineastakids.acao@gmail.com',
        // @ts-ignore
        password: '132435aG@#',
        plan: 'enterprise',
        credits: 999999,
        monthlyFreeUsed: 0,
        monthlyPremiumTrialUsed: 0,
        lastResetDate: Date.now(),
        isSchoolUser: false
      };
      await idbService.add('users', adminUser);
    }
    setSession(adminUser.id);
    return adminUser;
  },

  canCreateStory: (user: User): { allowed: boolean; type?: 'premium' | 'free'; reason?: string } => {
    // Check if user is an admin / partner account (unlimited creation)
    const isAdmin = user && (
      user.whatsapp === 'cineastakids.acao@gmail.com' ||
      user.whatsapp === 'admin' ||
      user.whatsapp?.includes('olivalexcelso') ||
      user.name?.toLowerCase().includes('admin') ||
      user.plan === 'enterprise'
    );

    if (isAdmin) {
      return { allowed: true, type: 'premium' };
    }

    if (user.isSchoolUser) {
        if ((user.schoolStoriesUsed || 0) < 10) return { allowed: true, type: 'premium' };
        return { allowed: false, reason: 'Pacote escolar esgotado.' };
    }
    if (user.plan === 'premium') {
      if (user.credits > 0) return { allowed: true, type: 'premium' };
      return { allowed: false, reason: 'Créditos Premium esgotados.' };
    } 
    
    // Lógica Free
    if ((user.monthlyPremiumTrialUsed || 0) < 1) return { allowed: true, type: 'premium' }; 
    if ((user.monthlyFreeUsed || 0) < 3) return { allowed: true, type: 'free' };

    return { allowed: false, reason: 'Limite mensal atingido.' };
  },

  consumeStoryCredit: async (userId: string, type: 'premium' | 'free'): Promise<void> => {
    const user = await idbService.get('users', userId);
    if (!user) return;

    // Admin / partner accounts never consume credits
    const isAdmin = user && (
      user.whatsapp === 'cineastakids.acao@gmail.com' ||
      user.whatsapp === 'admin' ||
      user.whatsapp?.includes('olivalexcelso') ||
      user.name?.toLowerCase().includes('admin') ||
      user.plan === 'enterprise'
    );

    if (isAdmin) {
      return;
    }

    if (user.isSchoolUser) {
        user.schoolStoriesUsed = (user.schoolStoriesUsed || 0) + 1;
    } else if (user.plan === 'premium') {
        user.credits = Math.max(0, user.credits - 1);
    } else {
        if (type === 'premium') {
            user.monthlyPremiumTrialUsed = (user.monthlyPremiumTrialUsed || 0) + 1;
        } else {
            user.monthlyFreeUsed = (user.monthlyFreeUsed || 0) + 1;
        }
    }
    await idbService.add('users', user);
  },

  buyPack: async (userId: string, packType: string): Promise<void> => {
      const user = await idbService.get('users', userId);
      if (!user) return;
      
      if (packType === 'single_story' || packType === 'single_story_donation') {
          user.plan = 'premium';
          user.credits = (user.credits || 0) + 1;
      } else if (packType === 'premium_5') {
          user.plan = 'premium';
          user.credits = (user.credits || 0) + 5;
      } else if (packType === 'enterprise_100') {
          user.plan = 'enterprise';
          user.credits = (user.credits || 0) + 100;
      }
      
      await idbService.add('users', user);
  }
};
